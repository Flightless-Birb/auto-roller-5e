import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { groupingKey, isActiveGM } from "../utils.mjs";

const SETTING_KEY = "enableGroupTurnRingHighlight";
const DEFAULT_RING_COLOR = "#ff9829";

// Flag holding a highlighted token's original ring color, as { color } so an originally
// unset color (null) can still be told apart from "not highlighted". Kept on the token
// rather than in memory so a highlight can always be undone — after a reload, by a
// different GM, or after the setting is switched off mid-group.
const ORIGINAL_COLOR_FLAG = "originalRingColor";

// Matches CONFIG.Canvas.dispositionColors' PARTY/FRIENDLY/NEUTRAL/HOSTILE/SECRET keys.
// Hardcoded rather than read live: CONFIG.Canvas.dispositionColors is confirmed to
// exist (per a foundryvtt/foundryvtt GitHub issue referencing exactly these keys), but
// its value format (hex string vs number vs Color instance) isn't independently
// verifiable, and these values are trusted directly from hands-on usage.
const DISPOSITION_RING_COLORS = {
  PARTY: "#33bc4e",
  FRIENDLY: "#43dfdf",
  NEUTRAL: "#f1d836",
  HOSTILE: "#e72124",
  SECRET: "#a612d4",
};

// "Disposition Tint" is core.combatTrackerConfig.turnMarker.disposition — a nested
// field of the world-scoped combat tracker config, not a standalone setting and not part
// of the Dynamic Ring config. It belongs to the turn *marker* system specifically; the
// flag is just borrowed as the same on/off signal for whether OUR ring highlight should
// also use disposition colors.
//
// Per-token turnMarker.mode can override the world default: 0 = marker disabled for
// this token, 1 = use world defaults, 2 = this token's own turnMarker.disposition value
// applies instead.
const TURN_MARKER_MODE_CUSTOM = 2;

function isDispositionTintEnabled(tokenDoc) {
  const tokenTurnMarker = tokenDoc.turnMarker;
  if (tokenTurnMarker?.mode === TURN_MARKER_MODE_CUSTOM) {
    return !!tokenTurnMarker.disposition;
  }

  try {
    const config = game.settings.get("core", "combatTrackerConfig");
    return !!config?.turnMarker?.disposition;
  } catch (err) {
    console.warn(`${MODULE_ID} | group-turn-ring-highlight: couldn't read core.combatTrackerConfig`, err);
    return false;
  }
}

function dispositionColorKey(tokenDoc) {
  const D = CONST.TOKEN_DISPOSITIONS;
  switch (tokenDoc.disposition) {
    case D.FRIENDLY: return tokenDoc.actor?.hasPlayerOwner ? "PARTY" : "FRIENDLY";
    case D.NEUTRAL: return "NEUTRAL";
    case D.HOSTILE: return "HOSTILE";
    case D.SECRET: return "SECRET";
    default: return null;
  }
}

function ringColorFor(tokenDoc) {
  if (!isDispositionTintEnabled(tokenDoc)) return DEFAULT_RING_COLOR;
  const key = dispositionColorKey(tokenDoc);
  return key ? DISPOSITION_RING_COLORS[key] : DEFAULT_RING_COLOR;
}

function hasSavedColor(tokenDoc) {
  return foundry.utils.hasProperty(tokenDoc.flags ?? {}, `${MODULE_ID}.${ORIGINAL_COLOR_FLAG}`);
}

function highlightedTokens() {
  const tokens = [];
  for (const scene of game.scenes) {
    for (const tokenDoc of scene.tokens) if (hasSavedColor(tokenDoc)) tokens.push(tokenDoc);
  }
  return tokens;
}

// The ring-enabled tokens of the current combatant's group, or none when the feature is
// off or the current combatant isn't part of a group of two or more.
function desiredTokens(combat) {
  if (!isFeatureEnabled(SETTING_KEY) || !combat?.started) return [];
  const key = groupingKey(combat.combatant);
  if (!key) return [];
  const members = combat.combatants.filter((c) => c.token && (groupingKey(c) === key)).map((c) => c.token);
  if (members.length <= 1) return [];
  return members.filter((tokenDoc) => tokenDoc.ring?.enabled);
}

async function sync(combat) {
  const desired = new Map(desiredTokens(combat).map((t) => [t.uuid, t]));
  const flagPath = `flags.${MODULE_ID}.${ORIGINAL_COLOR_FLAG}`;
  const updatesByScene = new Map();
  const queueUpdate = (tokenDoc, update) => {
    const scene = tokenDoc.parent;
    if (!scene) return;
    if (!updatesByScene.has(scene)) updatesByScene.set(scene, []);
    updatesByScene.get(scene).push({ _id: tokenDoc.id, ...update });
  };

  for (const tokenDoc of highlightedTokens()) {
    if (desired.has(tokenDoc.uuid)) continue;
    const { color = null } = tokenDoc.getFlag(MODULE_ID, ORIGINAL_COLOR_FLAG) ?? {};
    queueUpdate(tokenDoc, { "ring.colors.ring": color, [flagPath]: _del });
  }

  for (const tokenDoc of desired.values()) {
    if (hasSavedColor(tokenDoc)) continue;
    const original = tokenDoc._source.ring?.colors?.ring ?? null;
    queueUpdate(tokenDoc, { "ring.colors.ring": ringColorFor(tokenDoc), [flagPath]: { color: original } });
  }

  for (const [scene, updates] of updatesByScene) {
    await scene.updateEmbeddedDocuments("Token", updates);
  }
}

// Syncs run strictly one after another. Turn changes during a cascade arrive ~50ms
// apart; overlapping syncs could otherwise read a ring an earlier sync already tinted
// and save that tint as the "original" color.
let syncQueue = Promise.resolve();

function queueSync(combat) {
  if (!game.user.isGM || !isActiveGM()) return;
  syncQueue = syncQueue
    .then(() => sync(combat))
    .catch((err) => console.error(`${MODULE_ID} | group-turn-ring-highlight:`, err));
}

// combatTurnChange (Foundry v14) fires on every client, after the Combat document's
// update has already been applied. This writes real, synced Token document fields, so
// it's gated to the active GM, both for multi-GM safety and because updating another
// user's token needs real permission. It always runs (even with the setting off) so any
// leftover highlight gets restored.
Hooks.on("combatTurnChange", (combat) => queueSync(combat));

Hooks.on("deleteCombat", (combat) => queueSync(game.combat === combat ? null : game.combat));

// Restores highlights left behind by a reload or a GM who disconnected mid-group.
Hooks.once("ready", () => queueSync(game.combat));

// A world setting's document is created the first time it's changed from its default,
// and updated after that.
function onSettingChange(setting) {
  if (setting.key === `${MODULE_ID}.${SETTING_KEY}`) queueSync(game.combat);
}
Hooks.on("createSetting", onSettingChange);
Hooks.on("updateSetting", onSettingChange);
