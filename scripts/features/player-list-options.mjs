import { isFeatureEnabled } from "../settings.mjs";
import { openRequestRollDialog, requestActorFor } from "./request-roll.mjs";

// Extra entries for the right-click menu on a user in the players list (bottom left).
// The menu's entries are built once, when the list first renders, so each entry checks
// its setting in `visible` (evaluated every time the menu opens) rather than when added.

// Both are shown under the same conditions as core's own "Pull to Scene" (a GM, and a
// player other than yourself), so they're predictably there; anything else that would
// stop them working is reported when clicked instead of silently hiding the option.

// Pulls one player to the scene and level the GM is viewing — the single-player version
// of the scene navigation's "Pull Everyone" on a level, which calls the same
// Scene#pullUsers with a level.
const pullToLevel = {
  label: "AUTOROLLER5E.PlayerList.PullToLevel",
  icon: "fa-solid fa-layer-group",
  visible: (li) => {
    if (!game.user.isGM || !isFeatureEnabled("enablePullToLevelOption")) return false;
    const user = game.users.get(li.dataset.userId);
    return !!user?.active && !user.isSelf && !!canvas.scene;
  },
  onClick: (event, li) => {
    if (!canvas.scene || !canvas.level) {
      ui.notifications.warn("AUTOROLLER5E.PlayerList.NoLevel", { localize: true });
      return;
    }
    canvas.scene.pullUsers([li.dataset.userId], { level: canvas.level.id });
  },
};

const requestRoll = {
  label: "AUTOROLLER5E.PlayerList.RequestRoll",
  icon: "fa-solid fa-dice-d20",
  // openRequestRollDialog warns when the player has no character to roll for.
  visible: (li) => {
    if (!game.user.isGM || !isFeatureEnabled("enableRequestRollOption")) return false;
    const user = game.users.get(li.dataset.userId);
    return !!user && !user.isSelf;
  },
  onClick: (event, li) => {
    const user = game.users.get(li.dataset.userId);
    if (user) openRequestRollDialog(user);
  },
};

Hooks.on("getUserContextOptions", (app, options) => {
  // Placed next to core's own "Pull to Scene", before Kick/Ban.
  const pullIndex = options.findIndex((o) => o.label === "PLAYERS.PullToScene");
  const insertAt = (pullIndex === -1) ? options.length : pullIndex + 1;
  options.splice(insertAt, 0, pullToLevel, requestRoll);
});
