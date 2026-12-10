import { MODULE_ID } from "./constants.mjs";
import { isActiveGM } from "./utils.mjs";

// The "Ring-Highlight Grouped Combatants' Turn" feature (removed in favour of showing the
// turn marker on every grouped token) tinted token rings and kept each token's original
// ring color in this flag until the highlight moved on. A world updated mid-highlight
// would keep those tints, so the active GM restores any token still carrying the flag,
// once, when the world loads.
const FLAG = "originalRingColor";

Hooks.once("ready", async () => {
  if (!game.user.isGM || !isActiveGM()) return;
  for (const scene of game.scenes) {
    const updates = scene.tokens
      .filter((token) => foundry.utils.hasProperty(token.flags ?? {}, `${MODULE_ID}.${FLAG}`))
      .map((token) => ({
        _id: token.id,
        "ring.colors.ring": token.getFlag(MODULE_ID, FLAG)?.color ?? null,
        [`flags.${MODULE_ID}.${FLAG}`]: _del,
      }));
    if (!updates.length) continue;
    try {
      await scene.updateEmbeddedDocuments("Token", updates);
    } catch (err) {
      console.error(`${MODULE_ID} | ring-highlight-cleanup:`, err);
    }
  }
});
