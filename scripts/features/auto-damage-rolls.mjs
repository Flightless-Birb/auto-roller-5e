import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { activityHasDamage, findActivityMessage, rollDamageAndLink } from "../damage-roll-utils.mjs";

const ROLL_DELAY_MS = 50;

// Two variants of the same automation, chosen by who is acting. These hooks run locally
// in the browser of whoever performed the activity, so gating on the acting user keeps
// each side's behavior independent:
//
// - GM: auto-rolls with no dialog (e.g. running an NPC's turn).
// - Player: a per-user opt-in that only removes the extra click — no dialogConfig
//   override, so the normal damage roll dialog still appears, exactly as clicking the
//   card's Damage button would.
const VARIANTS = {
  gm: {
    enabledKey: "enableAutoDamageRolls",
    requireHitKey: "requireHitForGMAutoDamage",
    dialogConfig: { configure: false },
  },
  player: {
    enabledKey: "enablePlayerAutoDamageRolls",
    requireHitKey: "requireHitForPlayerAutoDamage",
    dialogConfig: {},
  },
};

function activeVariant() {
  const variant = VARIANTS[game.user.isGM ? "gm" : "player"];
  return isFeatureEnabled(variant.enabledKey) ? variant : null;
}

// Save/damage activities — initial damage roll right after use.
Hooks.on("dnd5e.postUseActivity", (activity, usageConfig, results) => {
  const variant = activeVariant();
  if (!variant) return;
  if (activity.type === "attack") return;
  if (!activityHasDamage(activity)) return;

  const alreadyRolled = results?.rolls?.some(
    (r) => r.options?.type === "damage" || r.constructor?.name?.includes("Damage")
  );
  if (alreadyRolled) return;

  const usageMessageId = results?.message?.id;

  setTimeout(() => {
    rollDamageAndLink(activity, {
      originatingMessageId: usageMessageId,
      dialogConfig: { ...variant.dialogConfig },
    }).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});

Hooks.on("dnd5e.postRollAttack", (rolls, processData) => {
  const variant = activeVariant();
  if (!variant) return;

  const activity = processData?.subject;
  if (!activity) {
    console.warn(`${MODULE_ID} | postRollAttack: subject missing`, processData);
    return;
  }

  const roll = rolls[0];
  if (!roll) return;
  if (roll.isFumble) return;

  const isCritical = !!roll.isCritical;

  // AttackActivity#rollAttack sets the roll's options.target to the lone target's AC when
  // there's exactly one target, which is what D20Roll#isSuccess compares against. With
  // no single AC to compare to (no target, or several), the attack counts as a hit.
  if (isFeatureEnabled(variant.requireHitKey)) {
    const hasTarget = Number.isNumeric(roll.options?.target);
    if (!isCritical && hasTarget && !roll.isSuccess) return;
  }

  const attackMode = roll.options?.attackMode;
  const ammoId = roll.options?.ammunition;
  const ammunition = ammoId ? activity.actor?.items.get(ammoId) : undefined;

  // Link the damage to the usage card, the same as dnd5e's own Damage button does.
  // postRollAttack fires after the attack message is posted, so "the latest message for
  // this activity" is the attack roll itself; BasicRoll.buildPost stamps the usage card's
  // id on the roll as options.originatingMessage, which identifies the right card even
  // when an older card's Attack button was used.
  const originatingMessageId = roll.options?.originatingMessage
    ?? findActivityMessage(activity, (m) => m.type === "usage")?.id;

  setTimeout(() => {
    rollDamageAndLink(activity, {
      isCritical,
      attackMode,
      ammunition,
      originatingMessageId,
      dialogConfig: { ...variant.dialogConfig },
    }).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
