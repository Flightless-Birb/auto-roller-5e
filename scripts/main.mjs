import "./settings.mjs";
import "./features/auto-damage-rolls.mjs";
import "./features/auto-save-rolls.mjs";
import "./features/link-manual-saves.mjs";
import "./features/self-range-auto-target.mjs";
import "./features/auto-concentration-rolls.mjs";
import "./features/skip-usage-dialog.mjs";
import "./features/skip-roll-dialogs.mjs";
import "./features/anchor-self-range-templates.mjs";
import "./features/cascade-same-actor-turns.mjs";
import "./ring-highlight-cleanup.mjs";
import "./features/group-turn-markers.mjs";
import "./features/group-initiative-sync.mjs";
import "./features/auto-npc-initiative.mjs";
import "./features/token-hud-multi-select.mjs";
import "./features/spell-browser-button.mjs";
import "./features/equipment-browser-button.mjs";
import "./features/request-roll.mjs";
import "./features/player-list-options.mjs";
import "./features/create-effect.mjs";
import "./features/send-items.mjs";

import { MODULE_ID } from "./constants.mjs";

Hooks.once("init", () => console.log(`${MODULE_ID} | Initialized`));
