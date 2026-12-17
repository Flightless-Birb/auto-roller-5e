import { isFeatureEnabled } from "../settings.mjs";
import { groupingKey, registerWrapper } from "../utils.mjs";

const SETTING_KEY = "enableGroupTurnMarkers";

// Shows core's combat turn marker on every token in the current combatant's initiative
// group, not just the one whose turn it technically is.
//
// Core draws the marker in Token#_refreshTurnMarker, which only activates it when the
// token is the current combatant's (game.combat.combatant.tokenId === token.id), and
// Combat#_updateTurnMarkers only asks the current token (and any token still showing a
// marker) to refresh. Both are protected methods, and the tokens layer already tracks and
// animates markers as a set, so several can be active at once. This is purely a display
// change on each client: nothing is written to any document.

// Whether this token's combatant is in the same dnd5e grouping (Combatant5e#getGroupingKey)
// as the combatant whose turn it is, other than that combatant itself. Defeated members
// (marked defeated in the tracker, or with the defeated status, e.g. dead) get no marker.
function isGroupTurn(token) {
  const current = game.combat?.combatant;
  const key = groupingKey(current);
  if (!key) return false;
  const combatant = token.document.combatant;
  return !!combatant && (combatant !== current) && !combatant.isDefeated && (groupingKey(combatant) === key);
}

// Mirrors core's activation branch for group members; everything else (the current
// combatant's own marker, removal, disabled markers) is left to core.
function refreshTurnMarker(wrapped, ...args) {
  if (!isFeatureEnabled(SETTING_KEY) || !isGroupTurn(this)) return wrapped(...args);

  const { turnMarker } = this.document;
  const markersEnabled = CONFIG.Combat.settings.turnMarker.enabled
    && (turnMarker.mode !== CONST.TOKEN_TURN_MARKER_MODES.DISABLED);
  if (!markersEnabled) return wrapped(...args);

  if (!this.turnMarker) {
    this.turnMarker = this.addChildAt(new foundry.canvas.placeables.tokens.TokenTurnMarker(this), 0);
  }
  canvas.tokens.turnMarkers.add(this);
  this.turnMarker.draw();
}

// After core refreshes the current token (and clears stale markers), also refresh every
// other member of the current group so their markers appear.
function updateTurnMarkers(wrapped, ...args) {
  const result = wrapped(...args);
  if (!canvas.ready || !this.isView || !isFeatureEnabled(SETTING_KEY)) return result;
  const key = groupingKey(this.combatant);
  if (!key) return result;
  for (const combatant of this.combatants) {
    if (groupingKey(combatant) === key) combatant.token?._object?.renderFlags.set({ refreshTurnMarker: true });
  }
  return result;
}

Hooks.once("init", () => {
  registerWrapper("foundry.canvas.placeables.Token.prototype._refreshTurnMarker", refreshTurnMarker, "MIXED");
  registerWrapper("foundry.documents.Combat.prototype._updateTurnMarkers", updateTurnMarkers, "WRAPPER");
});

// A combatant marked defeated in the tracker, or an actor gaining or losing the defeated
// status (e.g. dead), drops or regains its marker straight away rather than at the next
// turn change. _updateTurnMarkers refreshes every token showing a marker plus, through
// the wrapper above, the rest of the current group.
function refreshGroupMarkers() {
  if (isFeatureEnabled(SETTING_KEY) && canvas.ready) game.combat?._updateTurnMarkers();
}

Hooks.on("updateCombatant", (combatant, changed) => {
  if ("defeated" in changed) refreshGroupMarkers();
});

for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) {
  Hooks.on(hook, (effect) => {
    if (effect.statuses?.has(CONFIG.specialStatusEffects.DEFEATED)) refreshGroupMarkers();
  });
}

// Turning the setting on or off redraws every marker straight away.
function onSettingChange(setting) {
  if ((setting.key !== `auto-roller-5e.${SETTING_KEY}`) || !canvas.ready) return;
  for (const token of canvas.tokens.placeables) token.renderFlags.set({ refreshTurnMarker: true });
}
Hooks.on("createSetting", onSettingChange);
Hooks.on("updateSetting", onSettingChange);
