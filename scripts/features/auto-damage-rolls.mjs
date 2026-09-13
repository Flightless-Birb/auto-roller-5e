import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { activityHasDamage, findActivityMessage, rollDamageAndLink } from "../damage-roll-utils.mjs";

const ROLL_DELAY_MS = 50;

// Skips the advantage/normal/disadvantage + bonus prompt for GM-performed attack rolls,
// when enabled. We never call rollAttack() ourselves — the GM triggers it by using the
// activity — so the only interception point is this pre-roll hook: it fires before the
// dialog is shown, and dnd5e only ever *defaults* dialog.configure via `??=`, so setting
// it to false here takes precedence and suppresses the dialog for that roll.
Hooks.on("dnd5e.preRollAttackV2", (config, dialog) => {
  if (!game.user.isGM) return;
  if (!isFeatureEnabled("skipRollConfigDialog")) return;
  dialog.configure = false;
});

// Save/damage activities — initial damage roll right after use.
Hooks.on("dnd5e.postUseActivity", (activity, ...rest) => {
  // These hooks run locally in the browser of whoever performed the activity.
  // Gating on the acting user keeps player-initiated rolls exactly as vanilla
  // dnd5e produces them, and only auto-rolls when a GM is the one acting
  // (e.g. running an NPC's turn).
  if (!game.user.isGM) return;
  if (!isFeatureEnabled("enableAutoDamageRolls")) return;
  if (activity.type === "attack") return;
  if (!activityHasDamage(activity)) return;

  const results = rest[rest.length - 1];
  const alreadyRolled = results?.rolls?.some(
    (r) => r.options?.type === "damage" || r.constructor?.name?.includes("Damage")
  );
  if (alreadyRolled) return;

  const usageMessageId = results?.message?.id;

  setTimeout(async () => {
    await rollDamageAndLink(activity, {
      originatingMessageId: usageMessageId,
      dialogConfig: { configure: false },
    });
  }, ROLL_DELAY_MS);
});

Hooks.on("dnd5e.postRollAttack", (rolls, processData) => {
  if (!game.user.isGM) return;
  if (!isFeatureEnabled("enableAutoDamageRolls")) return;

  const activity = processData?.subject;
  if (!activity) {
    console.warn(`${MODULE_ID} | postRollAttack: subject missing`, processData);
    return;
  }

  const roll = rolls[0];
  if (!roll) return;
  if (roll.isFumble) return;

  const isCritical = !!roll.isCritical;

  // Unlike the player version, this defaulted to always hit-gated with no toggle —
  // now a setting, matching requireHitForPlayerAutoDamage's shape on the other file.
  //
  // roll.options.target, not processData.target — postRollAttack's own payload has never
  // carried a target/AC field (confirmed absent in both 5.3.3 and 6.0.0 source), so this
  // read was silently always undefined and the hit-gate never actually gated anything.
  // AttackActivity#rollAttack sets rollConfig.target to the lone target's AC when there's
  // exactly one (dnd5e.mjs / attack.mjs: `target: targets.length === 1 ? targets[0].ac :
  // undefined`), which flows into the roll's own options the same way a save's DC does —
  // giving D20Roll#isSuccess/isFailure something to compare against. Still a no-op for
  // multi-target attacks (no single AC to compare to), same as before.
  if (isFeatureEnabled("requireHitForGMAutoDamage")) {
    const targetAC = roll.options?.target;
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
      dialogConfig: { configure: false },
    }).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
