import { MODULE_ID } from "../constants.mjs";
import { groupingKey, shouldHandleFeature } from "../utils.mjs";

const DEFAULT_RING_COLOR = "#ff9829";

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
// field of the world-scoped combat tracker config (confirmed directly from the live
// setting, not guessed), not a standalone setting and not part of the Dynamic Ring
// config. It belongs to the turn *marker* system specifically, which this feature
// otherwise has nothing to do with; the flag is just borrowed as the same on/off signal
// for whether OUR ring highlight should also use disposition colors.
//
// Per-token turnMarker.mode can override the world default: 0 = marker disabled for
// this token, 1 = use world defaults, 2 = this token's own turnMarker.disposition value
// applies instead (confirmed via exported actor JSON: prototypeToken.turnMarker.mode
// 0/1/2 on tokens literally named "Disabled"/"Default"/"Custom").
const TURN_MARKER_MODE_CUSTOM = 2;

function isDispositionTintEnabled(token) {
  const tokenTurnMarker = token?.document?.turnMarker;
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

function dispositionColorKey(token) {
  const D = CONST.TOKEN_DISPOSITIONS;
  switch (token.document.disposition) {
    case D.FRIENDLY: return token.actor?.hasPlayerOwner ? "PARTY" : "FRIENDLY";
    case D.NEUTRAL: return "NEUTRAL";
    case D.HOSTILE: return "HOSTILE";
    case D.SECRET: return "SECRET";
    default: return null;
  }
}

function ringColorFor(token) {
  if (!isDispositionTintEnabled(token)) return DEFAULT_RING_COLOR;
  const key = dispositionColorKey(token);
  return key ? DISPOSITION_RING_COLORS[key] : DEFAULT_RING_COLOR;
}

function groupMemberTokens(combat, key) {
  const tokens = [];
  for (const c of combat.combatants) {
    if (c.token?.object && groupingKey(c) === key) tokens.push(c.token.object);
  }
  return tokens;
}

// tokenId -> original ring.colors.ring value (including null, meaning "was unset"),
// so it can be restored exactly rather than reset to some assumed default. Paired with
// the scene those tokens live on, since a GM could switch scenes mid-highlight.
let originalRingColors = new Map();
let highlightedScene = null;

async function clearHighlights() {
  if (!originalRingColors.size || !highlightedScene) {
    originalRingColors.clear();
    return;
  }

  const updates = [...originalRingColors].map(([id, color]) => ({ _id: id, "ring.colors.ring": color }));
  const scene = highlightedScene;
  originalRingColors = new Map();
  highlightedScene = null;

  await scene.updateEmbeddedDocuments("Token", updates).catch((err) => console.error(`${MODULE_ID} |`, err));
}

async function applyHighlights(tokens) {
  // Derived from the tokens themselves rather than combat.scene, which can be null (a
  // Combat isn't always guaranteed to be scoped to a particular scene) even when its
  // combatants' tokens plainly are.
  const scene = tokens[0]?.document?.parent;
  if (!scene) return;

  const updates = [];
  for (const token of tokens) {
    if (token.document.parent !== scene) continue; // combatants must share one scene to update in a single call
    if (!token.document.ring?.enabled) continue; // nothing to tint without a ring
    originalRingColors.set(token.id, token.document.ring.colors?.ring ?? null);
    updates.push({ _id: token.id, "ring.colors.ring": ringColorFor(token) });
  }
  if (!updates.length) return;

  highlightedScene = scene;
  await scene.updateEmbeddedDocuments("Token", updates).catch((err) => console.error(`${MODULE_ID} |`, err));
}

// combatTurnChange (Foundry v14) fires on every client, after the Combat document's
// update has already been applied. This writes real, synced Token document fields (not
// a local render property), so unlike a purely cosmetic effect it's GM-gated both for
// multi-GM safety and because updating another user's token needs real permission.
Hooks.on("combatTurnChange", async (combat, prior, current) => {
  if (!shouldHandleFeature("enableGroupTurnRingHighlight")) return;
  if (!current) return;

  const currentCombatant = combat.combatants.get(current.combatantId);
  const key = groupingKey(currentCombatant);
  if (!key) {
    await clearHighlights();
    return;
  }

  const members = groupMemberTokens(combat, key);
  if (members.length <= 1) {
    await clearHighlights();
    return;
  }

  const memberIds = new Set(members.map((t) => t.id));
  const alreadyCorrect = memberIds.size === originalRingColors.size
    && [...memberIds].every((id) => originalRingColors.has(id));
  if (alreadyCorrect) return;

  await clearHighlights();
  await applyHighlights(members);
});

Hooks.on("deleteCombat", () => clearHighlights());
