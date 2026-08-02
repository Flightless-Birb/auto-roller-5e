import { MODULE_ID } from "./constants.mjs";

const DAMAGING_ACTIVITY_TYPES = new Set(["attack", "damage", "save"]);

export function activityHasDamage(activity) {
  if (!DAMAGING_ACTIVITY_TYPES.has(activity.type)) return false;
  const parts = activity.damage?.parts;
  return !!(parts?.length || parts?.size);
}

export function findActivityMessage(activity, predicate = () => true) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.getFlag("dnd5e", "activity")?.id === activity.id && predicate(m)) return m;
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
    await activity.rollDamage(rollConfig, dialogConfig);
  } catch (err) {
    console.error(`${MODULE_ID} | rollDamage failed:`, err);
    return null;
  } finally {
    delete activity.getDamageConfig;
  }

  const dmgMsg = findActivityMessage(
    activity,
    (m) => m.getFlag("dnd5e", "roll")?.type === "damage"
  );

  if (dmgMsg && originatingMessageId) {
    await dmgMsg.setFlag("dnd5e", "originatingMessage", originatingMessageId);
  }

  return dmgMsg ?? null;
}

// Wires the "re-render the damage message once a save comes in" trick used for
// save-type activities: when a target's save is recorded, dnd5e updates the usage
// message, but the damage message only re-reads save results (for apply-damage
// preselection) when IT re-renders — so this bumps a dummy flag on it to force that.
// Each caller supplies its own state maps so independent damage-roll features (e.g. the
// GM and player versions) don't share pending state with each other.
export function registerSaveRerenderListener(pendingSaveActivities, debounceTimers) {
  Hooks.on("updateChatMessage", (message) => {
    if (!pendingSaveActivities.has(message.id)) return;

    clearTimeout(debounceTimers.get(message.id));
    debounceTimers.set(
      message.id,
      setTimeout(async () => {
        debounceTimers.delete(message.id);

        const pending = pendingSaveActivities.get(message.id);
        pendingSaveActivities.delete(message.id);
        if (!pending?.damageMessageId) return;

        const dmgMsg = game.messages.get(pending.damageMessageId);
        if (!dmgMsg) return;

        await dmgMsg
          .setFlag("dnd5e", "_saveUpdate", Date.now())
          .catch((err) => console.error(`${MODULE_ID} | re-render trigger failed:`, err));
      }, 300)
    );
  });
}
