import "./settings.mjs";
import "./features/auto-damage-rolls.mjs";
import "./features/auto-damage-rolls-player.mjs";
import "./features/auto-save-rolls.mjs";
import "./features/skip-usage-dialog.mjs";
import "./features/anchor-self-range-templates.mjs";
import "./features/cascade-same-actor-turns.mjs";

import { MODULE_ID } from "./constants.mjs";

Hooks.once("init", () => console.log(`${MODULE_ID} | Initialized`));
