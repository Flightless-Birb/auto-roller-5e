import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { activityHasDamage, findActivityMessage, rollDamageAndLink, registerSaveRerenderListener } from "../damage-roll-utils.mjs";

const ROLL_DELAY_MS = 50;

// usageMessageId → { damageMessageId }
const pendingSaveActivities = new Map();
const debounceTimers = new Map();
registerSaveRerenderListener(pendingSaveActivities, debounceTimers);

// Player-facing mirror of auto-damage-rolls.mjs: automatically triggers the damage roll
// a player would otherwise click a separate button for, without touching how that roll
// itself behaves — no dialogConfig override is passed to rollDamageAndLink, so the
// normal roll/damage configuration dialog still appears, same as clicking the button
// manually would. GM-performed activities are untouched here (handled by the other
// file); this is a per-user preference each player opts into for themselves.
Hooks.on("dnd5e.postUseActivity", (activity, ...rest) => {
  if (game.user.isGM) return;
  if (!isFeatureEnabled("enablePlayerAutoDamageRolls")) return;
  if (activity.type === "attack") return;
  if (!activityHasDamage(activity)) return;

  const results = rest[rest.length - 1];
  const alreadyRolled = results?.rolls?.some(
    (r) => r.options?.type === "damage" || r.constructor?.name?.includes("Damage")
  );
  if (alreadyRolled) return;

  const usageMessageId = results?.message?.id;

  setTimeout(async () => {
    const dmgMsg = await rollDamageAndLink(activity, { originatingMessageId: usageMessageId });

    if (activity.type === "save" && usageMessageId) {
      pendingSaveActivities.set(usageMessageId, { damageMessageId: dmgMsg?.id ?? null });
    }
  }, ROLL_DELAY_MS);
});

Hooks.on("dnd5e.postRollAttack", (rolls, processData) => {
  if (game.user.isGM) return;
  if (!isFeatureEnabled("enablePlayerAutoDamageRolls")) return;

  const activity = processData?.subject;
  if (!activity) {
    console.warn(`${MODULE_ID} | postRollAttack: subject missing`, processData);
    return;
  }

  const roll = rolls[0];
  if (!roll) return;
  if (roll.isFumble) return;

  const isCritical = !!roll.isCritical;

  // Unlike the GM version (always hit-gated), whether misses also auto-roll damage is
  // a world/GM-controlled choice here — some tables want to see the damage regardless.
  if (isFeatureEnabled("requireHitForPlayerAutoDamage")) {
    const targetAC = processData?.target;
    const isHit = isCritical || targetAC == null || roll.total >= targetAC;
    if (!isHit) return;
  }

  const attackMode = roll.options?.attackMode;
  const ammoId = roll.options?.ammunition;
  const ammunition = ammoId ? activity.actor?.items.get(ammoId) : undefined;

  const usageMessage = findActivityMessage(activity);
  setTimeout(() => {
    rollDamageAndLink(activity, {
      isCritical,
      attackMode,
      ammunition,
      originatingMessageId: usageMessage?.id,
    }).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
