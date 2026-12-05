import { isFeatureEnabled } from "../settings.mjs";
import { registerWrapper } from "../utils.mjs";

// Both skips only apply to rolls made on a GM's own client; player rolls run on the
// player's client and are never touched.
//
// The pre-roll hooks below fire before dnd5e applies its modifier keys
// (BasicRoll.buildConfigure -> applyKeybindings), which only *default* dialog.configure via
// `??=`. So setting it here wins either way: false suppresses the dialog, and true forces it
// open even though Shift normally means "skip the dialog" in dnd5e.
//
// Holding Shift on a manual click reverses the skip and gives the standard dialog. Only
// the click's own event is consulted, so rolls this module makes itself (no event) are
// never affected by a key that happens to be held at the time.
function applySkip(config, dialog, settingKey) {
  if (!game.user.isGM || !isFeatureEnabled(settingKey)) return;
  dialog.configure = !!config.event?.shiftKey;
}

// Attack rolls ("attack" in the roll's hookNames).
Hooks.on("dnd5e.preRollAttackV2", (config, dialog) => applySkip(config, dialog, "skipRollConfigDialog"));

// Ability checks, skill checks, and tool checks all include "abilityCheck" in their
// hookNames (Actor5e#rollAbilityCheck, #rollSkillToolCheck), as does rolling initiative with
// its dialog. Saving throws, including concentration saves, include "savingThrow".
Hooks.on("dnd5e.preRollAbilityCheckV2", (config, dialog) => applySkip(config, dialog, "skipAbilityConfigDialog"));
Hooks.on("dnd5e.preRollSavingThrowV2", (config, dialog) => applySkip(config, dialog, "skipAbilityConfigDialog"));

// Actor5e#rollAbility opens an "Ability Check or Saving Throw?" prompt before either roll.
// dnd5e 6.0's own sheets don't use it (they have separate check and save buttons), but
// macros, hotbar entries, and other modules do. When skipping, go straight to the saving
// throw. Callers don't always pass an event, so the live keyboard state is checked too.
// Older macros pass the ability as a bare string (rollAbility("dex")), the pre-4.0
// signature; that's normalized to the config object both rolls expect.
function rollAbilityAsSave(wrapped, config = {}, dialog = {}, message = {}) {
  if (typeof config === "string") config = { ability: config };
  const shiftHeld = config.event?.shiftKey || game.keyboard?.isModifierActive("SHIFT");
  if (!game.user.isGM || !isFeatureEnabled("skipAbilityConfigDialog") || shiftHeld) {
    return wrapped(config, dialog, message);
  }
  return this.rollSavingThrow(config, dialog, message);
}

Hooks.once("init", () => {
  registerWrapper("dnd5e.documents.Actor5e.prototype.rollAbility", rollAbilityAsSave, "MIXED");
});
