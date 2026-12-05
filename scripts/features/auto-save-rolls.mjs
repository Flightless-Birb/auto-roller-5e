import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { isGmControlledActor, registerWrapper, shouldHandleFeature, usageHasSaveFrom } from "../utils.mjs";
import { activityHasDamage, findActivityMessage, waitForDamageMessage } from "../damage-roll-utils.mjs";
import { targetDescriptor, fixTargetDisplayMode } from "../chat-target-utils.mjs";

const ROLL_DELAY_MS = 50;
const REGION_BATCH_MS = 50;
const PENDING_TARGETS_TTL_MS = 5 * 60 * 1000;

// The GM's own damage auto-roll has no dialog, so it posts within a second or so; if it
// hasn't by now, it isn't coming (the roll failed or was cancelled by another module).
const GM_DAMAGE_WAIT_TIMEOUT_MS = 10_000;

// usageMessageId -> { descriptors, timeout }. The damage auto-roll is triggered by
// dnd5e.postUseActivity, independently of area placement, and a player's own auto-roll
// (or a manual Damage click) waits on a dialog that can take arbitrarily long. So the
// damage message may not exist yet when area membership is computed; this map lets the
// computed targets reach forward to it once it's created, in whichever order the two
// race. Keyed by usage message id (unique per cast), not activity uuid, which stays
// constant across every past use of the same spell.
const pendingAreaTargets = new Map();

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

// Whether this activity's damage is about to auto-roll near-instantly with no human
// interaction — the GM's own auto-damage-roll skips its dialog outright, so it's the one
// case fast and deterministic enough to be worth blocking saves for. A player's own
// auto-roll still shows their roll dialog, and a manual Damage click could come at any
// point, so neither is waited for.
function damageWillAutoRollImmediately(activity) {
  return isGmControlledActor(activity.actor) && isFeatureEnabled("enableAutoDamageRolls");
}

// Blocks the save-rolling sequence only for that one fast case above, so the damage card
// consistently appears before the save results in the log when it's cheap to guarantee.
// dnd5e's damage-application tray pre-selects each target's multiplier from the linked
// saves whenever it renders, so the order doesn't affect the result either way.
async function waitForDamageIfAutoRolling(activity, usageMessageId) {
  if (!activityHasDamage(activity) || !damageWillAutoRollImmediately(activity)) return;
  await waitForDamageMessage(usageMessageId, GM_DAMAGE_WAIT_TIMEOUT_MS);
}

function isDefeated(tokenDoc) {
  return !!(tokenDoc.actor?.statuses?.has(CONFIG.specialStatusEffects.DEFEATED) || tokenDoc.combatant?.isDefeated);
}

// Stamping usageMessageId as the save's system.origin (as the card's own Save button does
// via BasicRoll.buildPost) is what makes dnd5e count it toward the card's outcomes and
// the damage card's multiplier. Those outcomes are keyed by the save's speaker token, so
// the speaker is built from the target's own token — ChatMessage.getSpeaker({actor})
// would guess from the GM's canvas, finding no token when the GM is viewing another
// scene, or the wrong one for a linked actor with several.
async function rollSaveForToken(tokenDoc, activity, usageMessageId) {
  const actor = tokenDoc.actor;
  if (typeof actor?.rollSavingThrow !== "function") return;

  const ability = pickSaveAbility(actor, activity.save?.ability);
  const target = activity.save?.dc?.value;
  const speaker = ChatMessage.getSpeaker({ token: tokenDoc });
  const dialog = isFeatureEnabled("skipRollConfigDialog") ? { configure: false } : {};

  const data = { speaker };
  if (usageMessageId) data["system.origin"] = usageMessageId;

  try {
    await actor.rollSavingThrow({ ability, target }, dialog, { data });
  } catch (err) {
    console.error(`${MODULE_ID} | auto-save-rolls: rollSavingThrow failed:`, err);
  }
}

// "usageId|tokenUuid" keys for saves that are queued or being rolled. Together with the
// card's already-attached saves, this keeps a token from rolling twice for one card —
// e.g. when the card's Place Template button is used again to fix a misplaced area, or
// an area that dnd5e splits into several regions covers the same token twice.
const claimedSaves = new Set();

async function rollSavesFor(activity, tokenDocs, usage) {
  const claimed = [];
  for (const tokenDoc of new Set(tokenDocs)) {
    if (!isGmControlledActor(tokenDoc.actor) || isDefeated(tokenDoc)) continue;
    if (usage) {
      const key = `${usage.id}|${tokenDoc.uuid}`;
      if (claimedSaves.has(key) || usageHasSaveFrom(usage, tokenDoc.uuid)) continue;
      claimedSaves.add(key);
      claimed.push({ tokenDoc, key });
    } else {
      claimed.push({ tokenDoc, key: null });
    }
  }
  if (!claimed.length) return;

  try {
    await waitForDamageIfAutoRolling(activity, usage?.id);
    for (const { tokenDoc } of claimed) await rollSaveForToken(tokenDoc, activity, usage?.id);
  } finally {
    for (const { key } of claimed) if (key) claimedSaves.delete(key);
  }
}

// Directly targeted save activities (single or multi-target, no area shape).
// The caster's targeted tokens are written to system.targets on the usage message
// (dnd5e 6.0's ItemMessageData.targets field) and sync to every client as normal
// ChatMessage data, so no custom socket is needed to read them from the GM's client.
Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("enableAutoSaveRolls")) return;
  if (message.type !== "usage") return;

  const activityUuid = message.system?.activity?.uuid;
  if (!activityUuid) return;

  const targets = message.system?.targets;
  if (!targets?.length) return;

  const activity = fromUuidSync(activityUuid);
  if (activity?.type !== "save") return;

  // Area activities are handled by the region hook below instead. system.targets can
  // still be non-empty for one (leftover manual targeting), so this can't be inferred
  // from the targets list alone.
  if (activity.target?.template?.type) return;

  setTimeout(() => {
    const tokenDocs = targets.map((t) => fromUuidSync(t.token)).filter((td) => td?.actor);
    rollSavesFor(activity, tokenDocs, message).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});

// --- Area-of-effect save activities ---
//
// dnd5e never auto-targets tokens under a placed area, so system.targets is empty here
// and tokens have to be found from the placed Region itself (dnd5e 6.0's TemplatePlacement
// creates Regions, flagged with flags.dnd5e.activity = the activity uuid and
// flags.dnd5e.origin = the casting token's uuid).
//
// A region doesn't record which usage card it was placed from, and the card's Place
// Template button can place one again later — so "the newest card for this activity"
// can be the wrong card. The placing client knows, so it stamps the card's id on the
// region data before creation: the card whose button is being handled, or else (initial
// use, where placement runs right after the card is created) this user's newest card.
const placingFromCard = new Map(); // activity uuid -> usage message id

async function trackPlaceTemplateSource(wrapped, event, target, message) {
  const action = target?.dataset?.action ?? message?.system?.getButton?.(target)?.action;
  if (action !== "placeTemplate" || !message?.id) return wrapped(event, target, message);
  placingFromCard.set(this.uuid, message.id);
  try {
    return await wrapped(event, target, message);
  } finally {
    placingFromCard.delete(this.uuid);
  }
}

Hooks.once("init", () => {
  registerWrapper("dnd5e.documents.activity.SaveActivity.prototype.onChatAction", trackPlaceTemplateSource, "WRAPPER");
});

Hooks.on("dnd5e.createMeasuredTemplate", (activity, regionData) => {
  if (activity?.type !== "save") return;
  const usageMessageId = placingFromCard.get(activity.uuid) ?? findActivityMessage(
    activity, (m) => m.type === "usage" && m.author?.id === game.user.id
  )?.id;
  if (!usageMessageId) return;
  for (const data of regionData) foundry.utils.setProperty(data, `flags.${MODULE_ID}.usageMessageId`, usageMessageId);
});

// Which tokens inside the area the activity actually affects. Per the 5e rules for
// self-originating areas (cones, lines, emanations), the caster isn't included, and the
// activity's "affects" type narrows by disposition relative to the caster.
function isAffected(activity, tokenDoc, originToken) {
  if (!originToken) return true;
  if (tokenDoc.uuid === originToken.uuid) return activity.range?.units !== "self";
  switch (activity.target?.affects?.type) {
    case "ally": return tokenDoc.disposition === originToken.disposition;
    case "enemy": return tokenDoc.disposition !== originToken.disposition;
    default: return true;
  }
}

function resolveUsageMessage(activity, region) {
  const stamped = region.flags?.[MODULE_ID]?.usageMessageId;
  return (stamped && game.messages.get(stamped)) || findActivityMessage(activity, (m) => m.type === "usage");
}

async function handleAreaPlacement({ activityUuid, regions }) {
  const activity = fromUuidSync(activityUuid);
  if (activity?.type !== "save") return;

  // Tokens come from the region's own scene, not the canvas: dnd5e creates the region on
  // whichever scene the *placing* user is viewing, which needn't be the GM's, and
  // testInsideRegion throws for a token from a different scene. testInsideRegion tests
  // the token's whole footprint and also applies the region's elevation band and levels
  // (dnd5e restricts template regions to the placer's current level), so a token on
  // another floor of a multi-level scene is already excluded.
  const scene = regions[0].parent;
  if (!scene) return;
  const sceneRegions = regions.filter((r) => r.parent === scene);

  const usageMsg = resolveUsageMessage(activity, sceneRegions[0]);
  const originToken = fromUuidSync(sceneRegions[0].flags?.dnd5e?.origin) ?? null;

  const tokens = scene.tokens.filter((td) => td.actor
    && sceneRegions.some((r) => td.testInsideRegion(r))
    && isAffected(activity, td, originToken));

  // Reflect the computed area membership in the targeting reticle and the relevant chat
  // cards' target lists — cosmetic/chat-card sync only, wrapped separately so it can never
  // block the actual save rolling below.
  try {
    // Token#setTarget targets for this client's own user, and only works for tokens on
    // the viewed scene. releaseOthers only on the first call clears any pre-existing
    // selection once without each later call undoing the one before it.
    if (scene.isView) {
      let releaseOthers = true;
      for (const tokenDoc of tokens) {
        tokenDoc.object?.setTarget(true, { releaseOthers });
        releaseOthers = false;
      }
    }

    const descriptors = tokens.map((t) => targetDescriptor(t)).filter(Boolean);
    if (descriptors.length && usageMsg) {
      // The usage card (what the "Effects" tray reads its targets from) always exists by
      // the time its area is placed, so it can be patched directly.
      usageMsg
        .update({ "system.targets": descriptors })
        .then(() => fixTargetDisplayMode(usageMsg))
        .catch((err) => console.error(`${MODULE_ID} |`, err));

      // The damage card has no such guarantee — see pendingAreaTargets above. Looked up
      // by its link to this specific card, not by activity, which would find an earlier
      // cast's damage card.
      const existingDamageMsg = dnd5e.registry.messages.get(usageMsg.id, "damage").at(-1);
      if (existingDamageMsg) {
        existingDamageMsg
          .update({ "system.targets": descriptors })
          .then(() => fixTargetDisplayMode(existingDamageMsg))
          .catch((err) => console.error(`${MODULE_ID} |`, err));
      } else {
        clearTimeout(pendingAreaTargets.get(usageMsg.id)?.timeout);
        const timeout = setTimeout(() => pendingAreaTargets.delete(usageMsg.id), PENDING_TARGETS_TTL_MS);
        pendingAreaTargets.set(usageMsg.id, { descriptors, timeout });
      }
    }
  } catch (err) {
    console.error(`${MODULE_ID} |`, err);
  }

  await rollSavesFor(activity, tokens, usageMsg);
}

// Regions created together for one placement (dnd5e splits an area attached to several
// tokens into one region each) are collected briefly and handled as one area, so targets
// are the union rather than whichever region was processed last.
const pendingRegionBatches = new Map();

Hooks.on("createRegion", (regionDoc) => {
  if (!shouldHandleFeature("enableAutoSaveRolls")) return;

  const activityUuid = regionDoc.flags?.dnd5e?.activity;
  if (!activityUuid) return;

  const key = regionDoc.flags?.[MODULE_ID]?.usageMessageId ?? activityUuid;
  let batch = pendingRegionBatches.get(key);
  if (!batch) {
    batch = { activityUuid, regions: [], timer: null };
    pendingRegionBatches.set(key, batch);
  }
  batch.regions.push(regionDoc);
  clearTimeout(batch.timer);
  batch.timer = setTimeout(() => {
    pendingRegionBatches.delete(key);
    handleAreaPlacement(batch).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, REGION_BATCH_MS);
});

