import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { isGmControlledActor, shouldHandleFeature } from "../utils.mjs";
import { activityHasDamage, waitForDamageMessage } from "../damage-roll-utils.mjs";

const ROLL_DELAY_MS = 50;
const PENDING_TARGETS_TTL_MS = 5 * 60 * 1000;

// Mirrors TargetsField.getDescriptors()'s shape ({ name, img, actor, token, ac }, dnd5e
// 6.0's replacement for the old getTargetDescriptors util) so patched system data looks
// identical to what dnd5e itself would have written had the caster targeted these tokens
// by hand. Takes the token placeable itself (not just its actor) since the schema now
// records the actor and token UUIDs as two separate fields rather than one ambiguous uuid.
function targetDescriptor(token) {
  const actor = token?.actor;
  if (!actor?.uuid || !token?.document?.uuid) return null;
  const ac = actor.statuses?.has("coverTotal") ? null : (actor.system?.attributes?.ac?.value ?? null);
  return { name: actor.name, img: actor.img, actor: actor.uuid, token: token.document.uuid, ac };
}

// dnd5e 6.0 moved chat-message linkage off flags onto dedicated per-type system data
// models: flags.dnd5e.activity.uuid -> system.activity.uuid.
// Named distinctly from damage-roll-utils.mjs's own findActivityMessage (which matches
// on an activity *object*'s .id, not a uuid string) — same job, different signature,
// easy to conflate otherwise.
function findMessageByActivityUuid(activityUuid, predicate = () => true) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.system?.activity?.uuid === activityUuid && predicate(m)) return m;
  }
  return undefined;
}

// usageMessageId -> { descriptors, timeout }. auto-damage-rolls.mjs's/-player.mjs's
// damage auto-roll is triggered by dnd5e.postUseActivity, which fires right after the
// activity is used — often well before the area template/region is even placed (and,
// for a player's own auto-roll, before their roll dialog is even confirmed, which can
// take arbitrarily long). That means the damage message frequently doesn't exist yet by
// the time this module finishes computing area membership, so setting the targeting
// reticle beforehand doesn't help a message that hasn't been created yet. This map lets
// the area-membership computation reach forward to a damage message that hasn't been
// created yet, in whichever order the two independent features happen to race.
//
// Keyed by usage message id (unique per cast) rather than activity uuid, which stays
// constant across every past use of the same spell/attack — using activity uuid here
// previously meant a second cast of the same spell could overwrite a first cast's still-
// pending entry, and, more importantly, made the "does a damage message already exist"
// check below match a stale damage message left over from an earlier cast instead of
// correctly finding none for *this* cast (confirmed live: a player's damage roll, stuck
// behind their own confirmation dialog, matched an older test cast's already-resolved
// damage message and updated that instead of ever reaching this pending path).
const pendingAreaTargets = new Map();

// RecordedTargetsElement (dnd5e 6.0's target-pill list, shared by the usage and damage
// cards — client/applications/components/recorded-targets.mjs) locks in a "targeted" vs
// "selected" display mode the first time it renders, and caches that choice on
// message._targetState.mode — which survives every later re-render of the same message.
// A usage/damage message for an area activity is necessarily first rendered with
// system.targets still empty (nobody's been auto-targeted yet, since placement hasn't
// finished), so that very first render's RecordedTargetsElement sees !hasRecordedTargets
// and locks in "selected" mode — meaning it reads canvas.tokens.controlled from then on,
// not system.targets, no matter how correctly we later populate it. This module only
// *targets* the affected tokens (Foundry's reticle), never selects them, so "selected"
// mode always shows "No Targets" regardless of what system.targets says.
//
// Resetting the cached mode (message._targetState.mode = "") before writing
// system.targets was the first fix attempted here, on the theory that update()'s own
// internal re-render would then re-evaluate correctly against the fresh data. Confirmed
// live that this isn't reliable: logging showed the cached mode was already "selected"
// again by the time our own .then() callback ran, despite system.targets being correctly
// populated by then — the re-render triggered by the update races ahead of that same
// update's data actually settling, a timing race inside Foundry's own update/render
// pipeline that can't be out-ordered from outside it by resetting a cache beforehand.
//
// What does work: once the update has actually resolved (system.targets confirmed
// populated at that point), directly set .targetingMode on the *live, currently
// connected* element, if one exists. Unlike the cached mode, that setter re-evaluates
// hasRecordedTargets fresh every time it's invoked — by now it's true, so it locks
// "targeted" correctly and rebuilds the target list itself, without waiting on (or
// racing) another render.
function fixTargetDisplayMode(message) {
  if (message?._targetState) message._targetState.mode = "";
  const el = document.querySelector(`[data-message-id="${message.id}"] recorded-targets`);
  if (el) el.targetingMode = "targeted";
}

Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("enableAutoSaveRolls")) return;
  if (message.type !== "damage") return;

  const usageMessageId = message.system?.origin?.id;
  if (!usageMessageId) return;

  const pending = pendingAreaTargets.get(usageMessageId);
  if (!pending) return;

  pendingAreaTargets.delete(usageMessageId);
  clearTimeout(pending.timeout);
  message.update({ "system.targets": pending.descriptors })
    .then(() => fixTargetDisplayMode(message))
    .catch((err) => console.error(`${MODULE_ID} |`, err));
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

// Whether this activity's damage is about to auto-roll on this same (GM) client,
// near-instantly and with no human interaction — the GM's own auto-damage-roll skips its
// dialog outright (dialogConfig: {configure: false} in auto-damage-rolls.mjs), so it's
// the one case fast and deterministic enough to be worth blocking saves for. A player's
// own auto-roll still shows their normal roll dialog, and a manual "Roll Damage" click
// could come from anyone at any point — waiting for either of those risks stalling every
// save for seconds or minutes, which is exactly why this only checks for the GM case.
// (isGmControlledActor rather than "did a GM literally click" — matches the rest of this
// file's ownership-based gating; an NPC/monster casting a spell is definitionally this.)
function damageWillAutoRollImmediately(activity) {
  return isGmControlledActor(activity.actor) && isFeatureEnabled("enableAutoDamageRolls");
}

// Blocks the save-rolling sequence only for that one fast/deterministic case above, so
// the damage card consistently appears before any save results in the log when it's
// cheap to guarantee. Every other case (player auto-roll, manual clicks) rolls saves
// immediately — dnd5e 6.0's own damage-application tray now natively pre-selects each
// target's multiplier from the linked save's outcome (DamageApplicationElement#saveMultiplier,
// reading system.onSave + origin.system.outcomes), so there's no longer a module-side
// multiplier write that depends on the damage card already existing.
async function waitForDamageIfAutoRolling(activity, usageMessageId) {
  if (!activityHasDamage(activity) || !damageWillAutoRollImmediately(activity)) return;
  await waitForDamageMessage(usageMessageId);
}

// usageMessageId identifies *this specific cast* (unique per use), unlike activity.id
// which stays constant across every past use of the same spell/attack. Stamping it as
// this save roll's own system.origin (dnd5e 6.0's ChatMessage5e#getAssociatedRolls /
// UsageMessageData#outcomes look up related rolls by this same link, the same way dnd5e's
// own manually-clicked save button does via BasicRoll.buildPost) is what lets dnd5e's
// native damage-multiplier preselection correctly account for saves this module rolled —
// without it, an auto-rolled save wouldn't be recognized as belonging to this usage at all.
async function rollSaveForActor(actor, activity, usageMessageId) {
  if (typeof actor?.rollSavingThrow !== "function") return;

  const ability = pickSaveAbility(actor, activity.save?.ability);
  const target = activity.save?.dc?.value;
  const speaker = ChatMessage.getSpeaker({ actor });
  const dialog = isFeatureEnabled("skipRollConfigDialog") ? { configure: false } : {};

  try {
    await actor.rollSavingThrow(
      { ability, target },
      dialog,
      { data: { speaker, "system.origin": usageMessageId } }
    );
  } catch (err) {
    console.error(`${MODULE_ID} | auto-save-rolls: rollSavingThrow failed:`, err);
  }
}

// Directly targeted save activities (single or multi-target, no area shape).
// The caster's targeted tokens are written to system.targets on the usage message
// (Activity#use -> ActivityMixin#messageFlags, dnd5e 6.0's ItemMessageData.targets field)
// and sync to every client as normal ChatMessage data, so no custom socket is needed to
// read them from the GM's client.
Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("enableAutoSaveRolls")) return;
  if (message.type !== "usage") return;

  const activityRef = message.system?.activity;
  if (!activityRef?.uuid) return;

  const targets = message.system?.targets;
  if (!targets?.length) return;

  // The activity DOCUMENT's own .type (e.g. "save"/"attack"/"damage") — SourceReferenceField,
  // the schema behind system.activity, only carries {uuid, chatFlavor}, not a type of its
  // own, unlike the old flags.dnd5e.activity shape which duplicated it there too.
  const activity = fromUuidSync(activityRef.uuid);
  if (activity?.type !== "save") return;

  // Area activities carry an empty string here (dnd5e itself treats this field the same
  // way, e.g. TemplatePlacement.fromActivity). system.targets can still be non-empty for
  // an area activity (e.g. leftover manual targeting), so this can't be inferred from the
  // targets list alone — area activities are handled by the region hook below instead.
  if (activity.target?.template?.type) return;

  setTimeout(async () => {
    await waitForDamageIfAutoRolling(activity, message.id);
    for (const t of targets) {
      const actor = fromUuidSync(t.actor);
      if (!isGmControlledActor(actor)) continue;
      await rollSaveForActor(actor, activity, message.id);
    }
  }, ROLL_DELAY_MS);
});

// Area-of-effect save activities. dnd5e never auto-targets tokens under a placed area
// shape, so system.targets is empty here — tokens have to be found from the placed
// document itself. That placement happens after the usage message is created and is a
// separate, interactive step, so this can't reuse the hook above; it reacts to the
// Region document's own creation instead (dnd5e's area-placement backend, matching
// Foundry v14's Scene Regions framework, which absorbed the old MeasuredTemplate document
// type — foundryvtt/foundryvtt#13089). This is a standard Foundry document-sync hook, so
// it fires on every client once placement completes.
//
// dnd5e itself never resolves which tokens are inside these regions — SaveActivity's
// roll button still only ever rolls for canvas.tokens.controlled, regardless of the
// placed region — and these regions are ephemeral (created and deleted again within
// seconds by dnd5e's placement workflow). RegionDocument#tokens is maintained
// reactively by core Foundry rather than computed at creation time, so it can't be
// trusted to be populated yet this soon after creation; testPoint() is used instead,
// a direct geometry test against the region's own shape data that doesn't depend on
// that reactive bookkeeping having caught up.
async function autoRollSavesFor(activity, actors, usageMessageId) {
  await waitForDamageIfAutoRolling(activity, usageMessageId);
  for (const actor of actors) {
    if (!isGmControlledActor(actor)) continue;
    await rollSaveForActor(actor, activity, usageMessageId);
  }
}

Hooks.on("createRegion", (regionDoc) => {
  if (!shouldHandleFeature("enableAutoSaveRolls")) return;

  // Regions are core Foundry documents, not one of dnd5e's own ChatMessage-style data
  // models, so dnd5e has nowhere to put this but a flag — confirmed still the case in
  // 6.0's TemplatePlacement (module/canvas/template-placement.mjs), which sets
  // flags.dnd5e.activity = activity.uuid on every region it creates, unchanged from
  // pre-6.0 behavior. The .origin fallback is for the older MeasuredTemplate-era shim,
  // where that key held the activity uuid instead; 6.0 repurposes .origin for the casting
  // token's uuid, but since .activity is always set first there now, that fallback is
  // simply never reached on a 6.0-created region.
  const activityUuid = regionDoc.flags?.dnd5e?.activity ?? regionDoc.flags?.dnd5e?.origin;
  if (!activityUuid) return;

  setTimeout(() => {
    const activity = fromUuidSync(activityUuid);
    if (activity?.type !== "save") return;

    // The usage card, not a roll-result message — computed here (rather than only inside
    // the try block below, where it used to live) so its id can also be threaded into
    // autoRollSavesFor as the unique per-cast correlation key.
    const usageMsg = findMessageByActivityUuid(activityUuid, (m) => m.type === "usage");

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

      const descriptors = tokens.map((t) => targetDescriptor(t)).filter(Boolean);
      if (descriptors.length) {
        // The activity's own usage card — what the "Effects" apply tray
        // (EffectApplicationElement, usage-card.hbs) reads its targets from — is
        // always created before area placement finishes, so it can be patched directly.
        if (usageMsg) {
          usageMsg
            .update({ "system.targets": descriptors })
            .then(() => fixTargetDisplayMode(usageMsg))
            .catch((err) => console.error(`${MODULE_ID} |`, err));
        }

        // The damage message (what the "Apply" tray on the damage card reads from) has
        // no such guarantee — see the comment on pendingAreaTargets above. Matched by
        // system.origin.id === usageMsg.id (this specific cast), not just activity type
        // — matching on activity type alone would find the most recent damage message
        // for this *activity* overall, which is wrong (and worse than merely "not found
        // yet") whenever an earlier cast of the same spell already has one.
        const existingDamageMsg = usageMsg
          ? findMessageByActivityUuid(activityUuid, (m) => m.type === "damage" && m.system?.origin?.id === usageMsg.id)
          : undefined;
        if (existingDamageMsg) {
          existingDamageMsg
            .update({ "system.targets": descriptors })
            .then(() => fixTargetDisplayMode(existingDamageMsg))
            .catch((err) => console.error(`${MODULE_ID} |`, err));
        } else if (usageMsg) {
          const timeout = setTimeout(() => pendingAreaTargets.delete(usageMsg.id), PENDING_TARGETS_TTL_MS);
          pendingAreaTargets.set(usageMsg.id, { descriptors, timeout });
        }
      }
    } catch (err) {
      console.error(`${MODULE_ID} |`, err);
    }

    autoRollSavesFor(activity, tokens.map((t) => t.actor), usageMsg?.id).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
