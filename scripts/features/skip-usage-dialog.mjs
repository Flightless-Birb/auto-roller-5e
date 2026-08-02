import { isFeatureEnabled } from "../settings.mjs";

// Skips the activity's own usage-configuration dialog (spell scaling/upcast level,
// concentration, resource consumption, and area-template creation choices — all one
// dialog, one flag: ActivityUsageDialog's `configure` option) for GM-performed activity
// use, when enabled. This hook fires locally in the browser of whoever uses the
// activity, so gating on the acting user leaves player-initiated activity use
// untouched, matching the rest of this module.
//
// Confirmed this does not skip interactive area-template placement itself: that's
// driven by a separate config value (config.create.measuredTemplate) set earlier during
// usage-config preparation, independent of whether this dialog is shown — so the
// area-of-effect save automation keeps working normally with this setting enabled.
Hooks.on("dnd5e.preUseActivity", (activity, usageConfig, dialogConfig) => {
  if (!game.user.isGM) return;
  if (!isFeatureEnabled("skipActivityConfigDialog")) return;
  dialogConfig.configure = false;
});
