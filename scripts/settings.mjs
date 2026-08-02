import { MODULE_ID } from "./constants.mjs";

export function isFeatureEnabled(key) {
  return game.settings.get(MODULE_ID, key);
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "enableAutoDamageRolls", {
    name: "Auto-Roll Damage",
    hint: "Automatically rolls damage after the GM attacks, casts a spell, or uses another damaging ability.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableAutoSaveRolls", {
    name: "Auto-Roll Saving Throws",
    hint: "Automatically rolls saving throws for NPCs and monsters targeted by a spell or ability.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "skipRollConfigDialog", {
    name: "Skip Roll Configuration Prompts",
    hint: "Skips the advantage/disadvantage prompt for GM attacks and auto-rolled saves, rolling normally instead.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "skipActivityConfigDialog", {
    name: "Skip Activity Configuration Prompts",
    hint: "Skips the GM's activity usage prompt (spell level, concentration, etc.), using the default choices instead.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "enablePlayerAutoDamageRolls", {
    name: "Auto-Roll My Damage",
    hint: "Automatically rolls your own damage after a hit, instead of clicking the Damage button. The roll dialog still appears.",
    scope: "user",
    config: true,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "requireHitForPlayerAutoDamage", {
    name: "Only Auto-Roll Player Damage on a Hit",
    hint: "Only auto-rolls a player's damage if the attack hits. Turn off to roll on a miss too.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableCascadeEndTurn", {
    name: "Cascade Turns for Grouped Combatants",
    hint: "Skips straight through every combatant dnd5e groups together in the tracker, except the last, which gets a normal turn.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "anchorSelfRangeTemplates", {
    name: "Anchor Self-Range Cone/Ray Templates",
    hint: "Anchors self-range cone and ray templates to your token instead of placing them freely. Requires the lib-wrapper module.",
    scope: "user",
    config: true,
    type: Boolean,
    default: false,
  });
});
