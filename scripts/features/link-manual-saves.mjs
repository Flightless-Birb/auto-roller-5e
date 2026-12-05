import { MODULE_ID } from "../constants.mjs";
import { shouldHandleFeature, usageHasSaveFrom } from "../utils.mjs";

const LINK_WINDOW_MS = 2 * 60 * 1000;

// dnd5e only counts a save toward a usage card's results (UsageMessageData#outcomes, which
// the card's roll summaries and the damage card's half/none multiplier both read) when the
// save message's system.origin points at that card and its roll carries the DC
// (D20Roll#isSuccess/isFailure return false without options.target). The card's own Save
// button sets both; a save rolled any other way, such as from the character sheet, sets
// neither. Linking it after the fact with the same two fields lets dnd5e handle everything
// else natively: updating system.origin re-tracks the message and refreshes the usage card,
// which in turn re-renders its damage cards, and a damage card rolled later reads the same
// outcomes when it's created.

// Save ids and "usageId|targetToken" pairs currently being linked, so near-simultaneous
// hook calls can't link the same save twice or two saves to the same target.
const claimed = new Set();

function isUnlinkedAbilitySave(message) {
  return message.type === "save"
    && message.system?.type === "ability"
    && !!message.system.ability
    && !message.system.origin
    && message.rolls.length > 0;
}

function saveActivityFor(usage) {
  if (usage.type !== "usage") return null;
  const activity = usage.getAssociatedActivity?.();
  return activity?.type === "save" ? activity : null;
}

function abilitiesOf(activity) {
  const ability = activity.save?.ability;
  return new Set(ability instanceof Set ? ability : [].concat(ability ?? []));
}

// Matched by token when the save names one; falls back to the actor only when it doesn't
// (a sheet roll made while viewing a scene the character has no token on).
function findTarget(usage, save) {
  const tokenUuid = save.getAssociatedToken()?.uuid;
  const actorUuid = save.getAssociatedActor()?.uuid;
  return usage.system?.targets?.find((t) => (tokenUuid ? t.token === tokenUuid : t.actor === actorUuid));
}

// Most recent qualifying usage card posted before this save, within the link window.
function findUsageFor(save) {
  const msgs = game.messages.contents;
  for (let i = msgs.indexOf(save) - 1; i >= 0; i--) {
    const usage = msgs[i];
    if (save.timestamp - usage.timestamp > LINK_WINDOW_MS) break;

    const activity = saveActivityFor(usage);
    if (!activity || !abilitiesOf(activity).has(save.system.ability)) continue;

    const target = findTarget(usage, save);
    if (!target || usageHasSaveFrom(usage, target.token)) continue;

    // A save that already carries a different DC was made for something else.
    const dc = activity.save?.dc?.value;
    const existingDc = save.rolls[0]?.options?.target;
    if (Number.isNumeric(existingDc) && Number(existingDc) !== dc) continue;

    return { usage, target, dc };
  }
  return null;
}

// The DC lives in two places: the roll's own options.target (D20Roll#isSuccess/isFailure,
// so it decides outcomes) and the d20 die term's options.target (the chat card's tick/cross
// display). D20Roll#configureModifiers only copies the first onto the second when the roll
// is built, so a roll whose DC is added afterwards needs both set by hand.
function rollsWithDc(save, dc) {
  return save.rolls.map((roll) => {
    const data = roll.toJSON();
    const target = Number.isNumeric(data.options?.target) ? data.options.target : dc;
    data.options = { ...data.options, target };
    const d20 = data.terms?.find((t) => t.faces === 20);
    if (d20) d20.options = { ...d20.options, target };
    return JSON.stringify(data);
  });
}

async function linkSave(save) {
  if (!isUnlinkedAbilitySave(save) || claimed.has(save.id)) return;

  const match = findUsageFor(save);
  if (!match) return;
  const { usage, target, dc } = match;

  const claimKey = `${usage.id}|${target.token}`;
  if (claimed.has(claimKey)) return;
  claimed.add(save.id);
  claimed.add(claimKey);

  const update = { "system.origin": usage.id };
  if (Number.isFinite(dc)) update.rolls = rollsWithDc(save, dc);

  // Outcomes are keyed by the save message's speaker token, so a sheet roll without one
  // would link but never count toward the damage card's multiplier.
  if (!save.speaker?.token) {
    const tokenDoc = fromUuidSync(target.token);
    if (tokenDoc?.parent) {
      update["speaker.scene"] = tokenDoc.parent.id;
      update["speaker.token"] = tokenDoc.id;
    }
  }

  try {
    await save.update(update);
  } catch (err) {
    console.error(`${MODULE_ID} | link-manual-saves: linking save failed:`, err);
  } finally {
    claimed.delete(save.id);
    claimed.delete(claimKey);
  }
}

// Only the table's active GM links (the update syncs to every client, so one writer is
// enough, and more would race each other); Foundry hands that role to another connected GM
// if the active one leaves.
Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("linkManualSaveRolls")) return;
  linkSave(message).catch((err) => console.error(`${MODULE_ID} | link-manual-saves:`, err));
});

// An area activity's targets are only filled in after its area is placed (auto-save-rolls'
// region handler), so a save rolled in that gap can't match yet. Retry unlinked saves
// posted after this card once its targets change.
Hooks.on("updateChatMessage", (message, changed) => {
  if (!shouldHandleFeature("linkManualSaveRolls")) return;
  if (!foundry.utils.hasProperty(changed, "system.targets") || !saveActivityFor(message)) return;

  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m === message) break;
    if (m.timestamp - message.timestamp <= LINK_WINDOW_MS) {
      linkSave(m).catch((err) => console.error(`${MODULE_ID} | link-manual-saves:`, err));
    }
  }
});
