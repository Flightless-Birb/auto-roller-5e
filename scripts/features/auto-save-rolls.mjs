import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { isActiveGM, isGmControlledActor } from "../utils.mjs";

const ROLL_DELAY_MS = 50;
const PENDING_TARGETS_TTL_MS = 5 * 60 * 1000;

function shouldHandle() {
  return game.user.isGM && isActiveGM() && isFeatureEnabled("enableAutoSaveRolls");
}

// Mirrors getTargetDescriptors()'s shape ({ name, img, uuid, ac }) so patched flag data
// looks identical to what dnd5e itself would have written had the caster targeted these
// tokens by hand.
function targetDescriptor(actor) {
  if (!actor?.uuid) return null;
  const ac = actor.statuses?.has("coverTotal") ? null : (actor.system?.attributes?.ac?.value ?? null);
  return { name: actor.name, img: actor.img, uuid: actor.uuid, ac };
}

function findActivityMessage(activityUuid, predicate = () => true) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.getFlag("dnd5e", "activity")?.uuid === activityUuid && predicate(m)) return m;
  }
  return undefined;
}

// activityUuid -> { descriptors, timeout }. auto-damage-rolls.mjs's damage auto-roll is
// triggered by dnd5e.postUseActivity, which fires right after the activity is used —
// often well before the area template/region is even placed. That means the damage
// message frequently already exists (with an empty/stale targets snapshot baked in) by
// the time this module finishes computing area membership, so setting the targeting
// reticle beforehand doesn't help a message that's already been created. This map lets
// the area-membership computation reach forward to a damage message that hasn't been
// created yet, in whichever order the two independent features happen to race.
const pendingAreaTargets = new Map();

Hooks.on("createChatMessage", (message) => {
  const activityUuid = message.getFlag("dnd5e", "activity")?.uuid;
  if (!activityUuid) return;

  const pending = pendingAreaTargets.get(activityUuid);
  if (!pending) return;
  if (message.getFlag("dnd5e", "roll")?.type !== "damage") return;

  pendingAreaTargets.delete(activityUuid);
  clearTimeout(pending.timeout);
  message.setFlag("dnd5e", "targets", pending.descriptors).catch((err) => console.error(`${MODULE_ID} |`, err));
});

// dnd5e's own manual roll button doesn't pin the ability to a single choice when an
// activity allows more than one (e.g. "Dexterity or Constitution") — it renders one
// button per eligible ability and leaves the choice to whoever clicks. Automating that
// choice, we pick the target's best save among the eligible abilities, matching how a
// creature would choose under the RAW "your choice" wording.
function pickSaveAbility(actor, abilities) {
  const list = abilities instanceof Set ? [...abilities] : Array.isArray(abilities) ? abilities : [abilities];
  if (list.length <= 1) return list[0];
  return list.reduce((best, ability) => {
    const score = actor.system.abilities?.[ability]?.save ?? -Infinity;
    const bestScore = actor.system.abilities?.[best]?.save ?? -Infinity;
    return score > bestScore ? ability : best;
  });
}

async function rollSaveForActor(actor, activity) {
  if (typeof actor?.rollSavingThrow !== "function") return;

  const ability = pickSaveAbility(actor, activity.save?.ability);
  const target = activity.save?.dc?.value;
  const speaker = ChatMessage.getSpeaker({ actor });
  const dialog = isFeatureEnabled("skipRollConfigDialog") ? { configure: false } : {};

  try {
    await actor.rollSavingThrow({ ability, target }, dialog, { data: { speaker } });
  } catch (err) {
    console.error(`${MODULE_ID} | auto-save-rolls: rollSavingThrow failed:`, err);
  }
}

// Directly targeted save activities (single or multi-target, no area shape).
// The caster's targeted tokens are written to flags.dnd5e.targets on the usage message
// (Activity#use -> ActivityMixin#messageFlags) and sync to every client as normal
// ChatMessage data, so no custom socket is needed to read them from the GM's client.
Hooks.on("createChatMessage", (message) => {
  if (!shouldHandle()) return;

  const activityFlag = message.getFlag("dnd5e", "activity");
  if (activityFlag?.type !== "save") return;

  const targets = message.getFlag("dnd5e", "targets");
  if (!targets?.length) return;

  const activity = fromUuidSync(activityFlag.uuid);
  if (!activity) return;

  // Area activities carry an empty string here (dnd5e itself treats this field the same
  // way, e.g. AbilityTemplate.fromActivity). flags.dnd5e.targets can still be non-empty
  // for an area activity (e.g. leftover manual targeting), so this can't be inferred from
  // the targets list alone — area activities are handled by the region hook below instead.
  if (activity.target?.template?.type) return;

  setTimeout(async () => {
    for (const t of targets) {
      const actor = fromUuidSync(t.uuid);
      if (!isGmControlledActor(actor)) continue;
      await rollSaveForActor(actor, activity);
    }
  }, ROLL_DELAY_MS);
});

// Area-of-effect save activities. dnd5e never auto-targets tokens under a placed area
// shape, so flags.dnd5e.targets is empty here — tokens have to be found from the placed
// document itself. That placement happens after the usage message is created and is a
// separate, interactive step, so this can't reuse the hook above; it reacts to the
// Region document's own creation instead (dnd5e's area-placement backend on the 6.0.x
// branch, matching Foundry v14's Scene Regions framework, which absorbed the old
// MeasuredTemplate document type — foundryvtt/foundryvtt#13089). This is a standard
// Foundry document-sync hook, so it fires on every client once placement completes.
//
// dnd5e itself never resolves which tokens are inside these regions — SaveActivity's
// roll button still only ever rolls for canvas.tokens.controlled, regardless of the
// placed region — and these regions are ephemeral (created and deleted again within
// seconds by dnd5e's placement workflow). RegionDocument#tokens is maintained
// reactively by core Foundry rather than computed at creation time, so it can't be
// trusted to be populated yet this soon after creation; testPoint() is used instead,
// a direct geometry test against the region's own shape data that doesn't depend on
// that reactive bookkeeping having caught up.
async function autoRollSavesFor(activity, actors) {
  for (const actor of actors) {
    if (!isGmControlledActor(actor)) continue;
    await rollSaveForActor(actor, activity);
  }
}

Hooks.on("createRegion", (regionDoc) => {
  if (!shouldHandle()) return;

  // The 6.0.x branch writes flags.dnd5e.activity directly. Older dnd5e (still on
  // MeasuredTemplate internally) writes flags.dnd5e.origin = activity uuid instead;
  // Foundry v14 appears to translate those MeasuredTemplate creation calls into real
  // Region documents for backward compatibility, carrying the old flag shape through
  // unchanged. Checking activity first means a real 6.0.x payload (which never sets
  // origin to an activity uuid — it's repurposed there for the triggering token) is
  // never shadowed by the fallback.
  const activityUuid = regionDoc.flags?.dnd5e?.activity ?? regionDoc.flags?.dnd5e?.origin;
  if (!activityUuid) return;

  setTimeout(() => {
    const activity = fromUuidSync(activityUuid);
    if (activity?.type !== "save") return;

    // Foundry v14 Scene Levels let a single scene stack multiple stories in the same X/Y
    // footprint (TokenDocument#level). A region's elevation band alone doesn't constrain
    // to one floor — it commonly spans up to Infinity (confirmed via live testing) — so a
    // token directly above the caster on a higher floor would otherwise be caught by the
    // same area. Constraining to the casting token's own level is skipped when there's no
    // resolvable origin token, or the scene isn't using levels at all (level is
    // null/undefined), preserving existing behavior for ordinary single-story scenes.
    const originToken = activity.actor?.getActiveTokens()[0];
    const originLevel = originToken?.document?.level;

    // TokenDocument#testInsideRegion is the actual function Foundry uses internally to
    // populate RegionDocument#tokens/TokenDocument#regions — it tests whether the
    // token's full bounds (its footprint, from getSize()) intersect the region, not
    // just a single point, and already accounts for the region's elevation band. A
    // plain center-point test (regionDoc.testPoint at the token's center) misses a
    // large creature whose footprint overlaps the region without its center doing so.
    const tokens = canvas.tokens.placeables
      .filter((t) => t.document.testInsideRegion(regionDoc))
      .filter((t) => originLevel == null || t.document.level === originLevel);

    // Reflect the computed area membership in Foundry's native targeting reticle and in
    // the relevant chat cards' targets lists — cosmetic/chat-card sync only, so it's
    // wrapped separately and must never be able to block the actual save rolling below.
    // (A wrong method name here previously threw synchronously and silently aborted the
    // rest of this callback, including autoRollSavesFor — this try/catch is what keeps
    // that class of bug from ever taking down save-rolling again.)
    try {
      // Token#setTarget always targets for the calling client's own game.user; passing
      // releaseOthers only on the first call clears any pre-existing selection once
      // without each subsequent call in this loop undoing the one before it.
      let releaseOthers = true;
      for (const token of tokens) {
        token.setTarget(true, { releaseOthers });
        releaseOthers = false;
      }

      const descriptors = tokens.map((t) => targetDescriptor(t.actor)).filter(Boolean);
      if (descriptors.length) {
        // The activity's own usage card — what the "Effects" apply tray
        // (EffectApplicationElement, usage-card.hbs) reads its targets from — is
        // always created before area placement finishes, so it can be patched
        // directly. It carries no flags.dnd5e.roll flag, unlike roll-result messages,
        // which is what distinguishes it from the damage message found below.
        const usageMsg = findActivityMessage(activityUuid, (m) => !m.getFlag("dnd5e", "roll"));
        if (usageMsg) {
          usageMsg.setFlag("dnd5e", "targets", descriptors).catch((err) => console.error(`${MODULE_ID} |`, err));
        }

        // The damage message (what the "Apply" tray on the damage card reads from) has
        // no such guarantee — see the comment on pendingAreaTargets above.
        const existingDamageMsg = findActivityMessage(activityUuid, (m) => m.getFlag("dnd5e", "roll")?.type === "damage");
        if (existingDamageMsg) {
          existingDamageMsg
            .setFlag("dnd5e", "targets", descriptors)
            .catch((err) => console.error(`${MODULE_ID} |`, err));
        } else {
          const timeout = setTimeout(() => pendingAreaTargets.delete(activityUuid), PENDING_TARGETS_TTL_MS);
          pendingAreaTargets.set(activityUuid, { descriptors, timeout });
        }
      }
    } catch (err) {
      console.error(`${MODULE_ID} |`, err);
    }

    autoRollSavesFor(activity, tokens.map((t) => t.actor)).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
