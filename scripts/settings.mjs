import { MODULE_ID } from "./constants.mjs";
import { createSettingsMenu } from "./settings-menu.mjs";

export function isFeatureEnabled(key) {
  return game.settings.get(MODULE_ID, key);
}

Hooks.once("init", () => {
  // Individually config:false — each is only reachable through one of the settings-menu
  // buttons registered below, rather than cluttering the module's own flat entry in the
  // main Configure Settings list.

  // --- GM Combat Automation ---
  game.settings.register(MODULE_ID, "enableAutoDamageRolls", {
    name: "AUTOROLLER5E.Settings.EnableAutoDamageRolls.Name",
    hint: "AUTOROLLER5E.Settings.EnableAutoDamageRolls.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "requireHitForGMAutoDamage", {
    name: "AUTOROLLER5E.Settings.RequireHitForGMAutoDamage.Name",
    hint: "AUTOROLLER5E.Settings.RequireHitForGMAutoDamage.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableAutoSaveRolls", {
    name: "AUTOROLLER5E.Settings.EnableAutoSaveRolls.Name",
    hint: "AUTOROLLER5E.Settings.EnableAutoSaveRolls.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableAutoRollConcentration", {
    name: "AUTOROLLER5E.Settings.EnableAutoRollConcentration.Name",
    hint: "AUTOROLLER5E.Settings.EnableAutoRollConcentration.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "skipRollConfigDialog", {
    name: "AUTOROLLER5E.Settings.SkipRollConfigDialog.Name",
    hint: "AUTOROLLER5E.Settings.SkipRollConfigDialog.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "skipAbilityConfigDialog", {
    name: "AUTOROLLER5E.Settings.SkipAbilityConfigDialog.Name",
    hint: "AUTOROLLER5E.Settings.SkipAbilityConfigDialog.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "skipActivityConfigDialog", {
    name: "AUTOROLLER5E.Settings.SkipActivityConfigDialog.Name",
    hint: "AUTOROLLER5E.Settings.SkipActivityConfigDialog.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "enableSelfRangeAutoTarget", {
    name: "AUTOROLLER5E.Settings.EnableSelfRangeAutoTarget.Name",
    hint: "AUTOROLLER5E.Settings.EnableSelfRangeAutoTarget.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "linkManualSaveRolls", {
    name: "AUTOROLLER5E.Settings.LinkManualSaveRolls.Name",
    hint: "AUTOROLLER5E.Settings.LinkManualSaveRolls.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableCreateEffect", {
    name: "AUTOROLLER5E.Settings.EnableCreateEffect.Name",
    hint: "AUTOROLLER5E.Settings.EnableCreateEffect.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // --- Player Combat Automation ---
  game.settings.register(MODULE_ID, "enablePlayerAutoDamageRolls", {
    name: "AUTOROLLER5E.Settings.EnablePlayerAutoDamageRolls.Name",
    hint: "AUTOROLLER5E.Settings.EnablePlayerAutoDamageRolls.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "requireHitForPlayerAutoDamage", {
    name: "AUTOROLLER5E.Settings.RequireHitForPlayerAutoDamage.Name",
    hint: "AUTOROLLER5E.Settings.RequireHitForPlayerAutoDamage.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "anchorSelfRangeTemplates", {
    name: "AUTOROLLER5E.Settings.AnchorSelfRangeTemplates.Name",
    hint: "AUTOROLLER5E.Settings.AnchorSelfRangeTemplates.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: false,
  });

  // --- Combat Tracker Automation ---
  game.settings.register(MODULE_ID, "enableCascadeEndTurn", {
    name: "AUTOROLLER5E.Settings.EnableCascadeEndTurn.Name",
    hint: "AUTOROLLER5E.Settings.EnableCascadeEndTurn.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "enableGroupTurnMarkers", {
    name: "AUTOROLLER5E.Settings.EnableGroupTurnMarkers.Name",
    hint: "AUTOROLLER5E.Settings.EnableGroupTurnMarkers.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "syncGroupInitiative", {
    name: "AUTOROLLER5E.Settings.SyncGroupInitiative.Name",
    hint: "AUTOROLLER5E.Settings.SyncGroupInitiative.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableAutoNpcInitiative", {
    name: "AUTOROLLER5E.Settings.EnableAutoNpcInitiative.Name",
    hint: "AUTOROLLER5E.Settings.EnableAutoNpcInitiative.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });

  // --- Token HUD Automation ---
  game.settings.register(MODULE_ID, "applyElevationToSelectedTokens", {
    name: "AUTOROLLER5E.Settings.ApplyElevationToSelectedTokens.Name",
    hint: "AUTOROLLER5E.Settings.ApplyElevationToSelectedTokens.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: false,
  });

  game.settings.register(MODULE_ID, "applyStatusEffectsToSelectedTokens", {
    name: "AUTOROLLER5E.Settings.ApplyStatusEffectsToSelectedTokens.Name",
    hint: "AUTOROLLER5E.Settings.ApplyStatusEffectsToSelectedTokens.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: false,
  });

  // --- Character Sheet Enhancement ---
  game.settings.register(MODULE_ID, "enableSpellBrowserButton", {
    name: "AUTOROLLER5E.Settings.EnableSpellBrowserButton.Name",
    hint: "AUTOROLLER5E.Settings.EnableSpellBrowserButton.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableEquipmentBrowserButton", {
    name: "AUTOROLLER5E.Settings.EnableEquipmentBrowserButton.Name",
    hint: "AUTOROLLER5E.Settings.EnableEquipmentBrowserButton.Hint",
    scope: "user",
    config: false,
    type: Boolean,
    default: true,
  });

  // --- Player List ---
  game.settings.register(MODULE_ID, "enableRequestRollOption", {
    name: "AUTOROLLER5E.Settings.EnableRequestRollOption.Name",
    hint: "AUTOROLLER5E.Settings.EnableRequestRollOption.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enablePullToLevelOption", {
    name: "AUTOROLLER5E.Settings.EnablePullToLevelOption.Name",
    hint: "AUTOROLLER5E.Settings.EnablePullToLevelOption.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.register(MODULE_ID, "enableSendItems", {
    name: "AUTOROLLER5E.Settings.EnableSendItems.Name",
    hint: "AUTOROLLER5E.Settings.EnableSendItems.Hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  // --- Settings menus ---
  game.settings.registerMenu(MODULE_ID, "gmCombatAutomationMenu", {
    name: "AUTOROLLER5E.Menu.GmCombatAutomation.Title",
    label: "AUTOROLLER5E.Menu.GmCombatAutomation.Title",
    hint: "AUTOROLLER5E.Menu.GmCombatAutomation.Hint",
    icon: "fa-solid fa-dice-d20",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.GmCombatAutomation.Title",
      keys: [
        "enableAutoDamageRolls",
        "requireHitForGMAutoDamage",
        "enableAutoSaveRolls",
        "linkManualSaveRolls",
        "enableAutoRollConcentration",
        "skipRollConfigDialog",
        "skipAbilityConfigDialog",
        "skipActivityConfigDialog",
        "enableSelfRangeAutoTarget",
        "enableCreateEffect",
      ],
    }),
    restricted: true,
  });

  game.settings.registerMenu(MODULE_ID, "playerCombatAutomationMenu", {
    name: "AUTOROLLER5E.Menu.PlayerCombatAutomation.Title",
    label: "AUTOROLLER5E.Menu.PlayerCombatAutomation.Title",
    hint: "AUTOROLLER5E.Menu.PlayerCombatAutomation.Hint",
    icon: "fa-solid fa-users",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.PlayerCombatAutomation.Title",
      keys: [
        "enablePlayerAutoDamageRolls",
        "requireHitForPlayerAutoDamage",
        "anchorSelfRangeTemplates",
      ],
    }),
    restricted: false,
  });

  game.settings.registerMenu(MODULE_ID, "combatTrackerAutomationMenu", {
    name: "AUTOROLLER5E.Menu.CombatTrackerAutomation.Title",
    label: "AUTOROLLER5E.Menu.CombatTrackerAutomation.Title",
    hint: "AUTOROLLER5E.Menu.CombatTrackerAutomation.Hint",
    icon: "fa-solid fa-list-ol",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.CombatTrackerAutomation.Title",
      keys: [
        "enableCascadeEndTurn",
        "enableGroupTurnMarkers",
        "syncGroupInitiative",
        "enableAutoNpcInitiative",
      ],
    }),
    restricted: true,
  });

  game.settings.registerMenu(MODULE_ID, "tokenHudAutomationMenu", {
    name: "AUTOROLLER5E.Menu.TokenHudAutomation.Title",
    label: "AUTOROLLER5E.Menu.TokenHudAutomation.Title",
    hint: "AUTOROLLER5E.Menu.TokenHudAutomation.Hint",
    icon: "fa-solid fa-street-view",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.TokenHudAutomation.Title",
      keys: [
        "applyElevationToSelectedTokens",
        "applyStatusEffectsToSelectedTokens",
      ],
    }),
    restricted: false,
  });

  game.settings.registerMenu(MODULE_ID, "playerListMenu", {
    name: "AUTOROLLER5E.Menu.PlayerList.Title",
    label: "AUTOROLLER5E.Menu.PlayerList.Title",
    hint: "AUTOROLLER5E.Menu.PlayerList.Hint",
    icon: "fa-solid fa-users-viewfinder",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.PlayerList.Title",
      keys: ["enableRequestRollOption", "enablePullToLevelOption"],
    }),
    restricted: true,
  });

  game.settings.registerMenu(MODULE_ID, "characterSheetEnhancementMenu", {
    name: "AUTOROLLER5E.Menu.CharacterSheetEnhancement.Title",
    label: "AUTOROLLER5E.Menu.CharacterSheetEnhancement.Title",
    hint: "AUTOROLLER5E.Menu.CharacterSheetEnhancement.Hint",
    icon: "fa-solid fa-id-card",
    type: createSettingsMenu({
      title: "AUTOROLLER5E.Menu.CharacterSheetEnhancement.Title",
      keys: ["enableSpellBrowserButton", "enableEquipmentBrowserButton", "enableSendItems"],
    }),
    restricted: false,
  });
});
