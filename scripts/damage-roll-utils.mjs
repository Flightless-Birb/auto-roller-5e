import { MODULE_ID } from "./constants.mjs";
import { findLastMessage } from "./utils.mjs";

const DAMAGING_ACTIVITY_TYPES = new Set(["attack", "damage", "save"]);

export function activityHasDamage(activity) {
  if (!DAMAGING_ACTIVITY_TYPES.has(activity.type)) return false;
  const parts = activity.damage?.parts;
  return !!(parts?.length || parts?.size);
}

// dnd5e 6.0 moved chat-message linkage off flags entirely, onto dedicated per-type system
// data models (RollMessageData): message.system.activity.{id,uuid} replaces
// flags.dnd5e.activity, and the message's own document type ("damage"/"save"/"attack"/
// "usage"/etc., selecting which data model applies) replaces flags.dnd5e.roll.type.
//
// Matched by uuid, not id: activity ids aren't unique across items — every item migrated
// or auto-created by dnd5e gets the same first-activity id (Activity.INITIAL_ID,
// "dnd5eactivity000").
export function findActivityMessage(activity, predicate = () => true) {
  return findLastMessage((m) => m.system?.activity?.uuid === activity.uuid && predicate(m));
}

// Returns the damage rolls, or null if nothing was rolled (dialog cancelled, a hook
// prevented the roll, or it threw).
export async function rollDamageAndLink(
  activity,
  { isCritical = false, attackMode, ammunition, originatingMessageId, dialogConfig = {} } = {}
) {
  if (!activityHasDamage(activity)) return null;
  if (typeof activity.rollDamage !== "function") return null;

  const rollConfig = { isCritical, attackMode, ammunition };

  // dnd5e 6.0: flags.dnd5e.originatingMessage was replaced by system.origin, a real
  // ForeignDocumentField rather than a flag holding a bare id string — same idea (link
  // the created message back to the usage message that triggered it), new location.
  // Matches dnd5e's own native pattern for this (its "Damage" button click handler sets
  // the same field, from BasicRoll.buildPost) — set directly in the roll's own
  // message-creation payload, not via a follow-up update after the message already
  // exists, since waitForDamageMessage's listener only ever inspects a message once, at
  // creation.
  const messageConfig = originatingMessageId ? { data: { "system.origin": originatingMessageId } } : {};

  try {
    return (await activity.rollDamage(rollConfig, dialogConfig, messageConfig)) ?? null;
  } catch (err) {
    console.error(`${MODULE_ID} | rollDamage failed:`, err);
    return null;
  }
}

const DAMAGE_MESSAGE_WAIT_TIMEOUT_MS = 120_000;

// Lets auto-save-rolls.mjs hold off rolling saves until the activity's damage has
// actually been posted to chat, so the damage card consistently appears before any save
// results in the log (clearer to read).
//
// Scoped by usageMessageId (the specific "activity used" message this cast produced),
// not by activity — the activity stays the same across every past use of that
// spell/attack, so a repeat cast could otherwise match a stale damage message from an
// earlier use. rollDamageAndLink (and dnd5e's own native roll-button handling,
// BasicRoll.buildPost) always stamps the fresh damage message with system.origin = the
// usage message that produced it, which is unique per cast, so that's what this keys off.
// dnd5e's message registry indexes messages by exactly that link.
//
// Event-driven (createChatMessage + updateChatMessage as a defensive fallback, in case
// some other path ever sets it via a follow-up update instead of at creation), not
// polled. The timeout is a safety net against a roll that never happens at all (dialog
// cancelled, roll failed, player disconnects); callers waiting on a roll that should be
// near-instant pass a much shorter one.
export async function waitForDamageMessage(usageMessageId, timeoutMs = DAMAGE_MESSAGE_WAIT_TIMEOUT_MS) {
  if (!usageMessageId) return undefined;

  const existing = dnd5e.registry.messages.get(usageMessageId, "damage").at(-1);
  if (existing) return existing;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      Hooks.off("createChatMessage", onEvent);
      Hooks.off("updateChatMessage", onEvent);
      clearTimeout(timer);
      resolve(value);
    };
    const onEvent = (message) => {
      if (message.type === "damage" && message.system?.origin?.id === usageMessageId) finish(message);
    };
    Hooks.on("createChatMessage", onEvent);
    Hooks.on("updateChatMessage", onEvent);
    const timer = setTimeout(() => {
      console.warn(`${MODULE_ID} | No damage message for usage ${usageMessageId} after ${timeoutMs}ms; continuing.`);
      finish(undefined);
    }, timeoutMs);
  });
}
