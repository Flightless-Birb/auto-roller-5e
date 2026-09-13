import { MODULE_ID } from "./constants.mjs";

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
export function findActivityMessage(activity, predicate = () => true) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.system?.activity?.id === activity.id && predicate(m)) return m;
  }
  return undefined;
}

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

  if (activity.type === "save") {
    const saveProto = Object.getPrototypeOf(activity);
    const parentGetDamageConfig = Object.getPrototypeOf(saveProto)?.getDamageConfig;
    // Patch falls back to parent class when targets haven't saved yet (avoids "false.allow" TypeError).
    activity.getDamageConfig = function (config = {}) {
      try {
        return saveProto.getDamageConfig.call(this, config);
      } catch (e) {
        if (!(e instanceof TypeError)) throw e;
        return parentGetDamageConfig ? parentGetDamageConfig.call(this, config) : config;
      }
    };
  }

  try {
    await activity.rollDamage(rollConfig, dialogConfig, messageConfig);
  } catch (err) {
    console.error(`${MODULE_ID} | rollDamage failed:`, err);
    return null;
  } finally {
    delete activity.getDamageConfig;
  }

  return findActivityMessage(activity, (m) => m.type === "damage") ?? null;
}

const DAMAGE_MESSAGE_WAIT_TIMEOUT_MS = 120_000;

function findMessageByOriginatingMessage(usageMessageId) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].system?.origin?.id === usageMessageId) return msgs[i];
  }
  return undefined;
}

// Lets auto-save-rolls.mjs hold off rolling saves until the activity's damage has
// actually been posted to chat, so the damage card consistently appears before any save
// results in the log (clearer to read).
//
// Scoped by usageMessageId (the specific "activity used" message this cast produced),
// not by activity — activity.id is the activity *document's* id, which stays the same
// across every past use of that spell/attack. Matching on that alone means a repeat cast
// (e.g. a recharge attack, or the same spell twice in one fight) can match a stale
// damage message from an earlier use, silently defeating the wait. rollDamageAndLink (and
// dnd5e's own native roll-button handling, BasicRoll.buildPost) always stamps the fresh
// damage message with system.origin = the usage message that produced it, which is
// unique per cast, so that's what this keys off instead.
//
// Event-driven (createChatMessage + updateChatMessage as a defensive fallback, in case
// some other path ever sets it via a follow-up update instead of at creation — see
// rollDamageAndLink), not polled: a player's own damage roll doesn't skip its roll dialog
// (enablePlayerAutoDamageRolls preserves that on purpose), and a manual "Roll Damage"
// click could come from anyone at any point, so the actual delay has no fixed timing to
// guess. The timeout below exists only as a safety net against a roll that never happens
// at all (dialog cancelled, player disconnects), not as the expected way this resolves.
export async function waitForDamageMessage(usageMessageId, timeoutMs = DAMAGE_MESSAGE_WAIT_TIMEOUT_MS) {
  if (!usageMessageId) return undefined;

  const existing = findMessageByOriginatingMessage(usageMessageId);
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
      if (message.system?.origin?.id === usageMessageId) finish(message);
    };
    Hooks.on("createChatMessage", onEvent);
    Hooks.on("updateChatMessage", onEvent);
    const timer = setTimeout(() => finish(undefined), timeoutMs);
  });
}
