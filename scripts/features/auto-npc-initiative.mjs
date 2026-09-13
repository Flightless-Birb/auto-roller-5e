import { MODULE_ID } from "../constants.mjs";
import { isGmControlledActor, shouldHandleFeature } from "../utils.mjs";

// createCombatant fires once per Combatant document even when several tokens are added
// to combat at once (e.g. dropping a group of identical monsters in together), so no
// batching logic is needed here beyond the per-combatant guard below.
//
// Actor5e#rollInitiative(options, rollOptions) — as opposed to rollInitiativeDialog,
// which shows the advantage/bonus prompt dnd5e's own "Roll Initiative" button uses —
// rolls directly via getInitiativeRoll() with no dialog at all (confirmed in dnd5e 6.0's
// actor.mjs). That's exactly the "GM auto-roll skips its dialog outright" precedent
// already used for GM-performed attack/damage rolls elsewhere in this module, so no
// separate setting is needed to control dialog visibility here.
Hooks.on("createCombatant", async (combatant) => {
  if (!shouldHandleFeature("enableAutoNpcInitiative")) return;

  // Already rolled — e.g. dnd5e's own initiative-group assignment for a combatant
  // joining an existing CombatantGroup, or this hook firing more than once for the
  // same document. Rolling again would silently discard that value.
  if (combatant.initiative != null) return;
  if (!isGmControlledActor(combatant.actor)) return;

  try {
    await combatant.actor.rollInitiative({ createCombatants: false });
  } catch (err) {
    console.error(`${MODULE_ID} | auto-npc-initiative: rollInitiative failed:`, err);
  }
});
