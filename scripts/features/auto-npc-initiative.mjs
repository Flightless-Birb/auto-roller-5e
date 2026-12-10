import { MODULE_ID } from "../constants.mjs";
import { isGmControlledActor, shouldHandleFeature } from "../utils.mjs";

const BATCH_DELAY_MS = 100;

// createCombatant fires once per Combatant, even when several tokens are added to combat
// together (e.g. a group of identical monsters). Those are collected for a moment and
// rolled in one Combat#rollInitiative call, because that's the only way dnd5e's
// "group initiative roll" setting can apply: Combat5e#rollInitiative rolls once per
// initiative grouping key *within a call* (or copies a value already rolled), so separate
// concurrent calls would give each goblin its own initiative — and dnd5e groups
// combatants in the tracker by floor(initiative), so they'd never form the group that
// the turn-cascade and group turn marker features key off.
//
// Combat#rollInitiative rolls directly with no dialog, the same "GM auto-roll skips its
// dialog" precedent used elsewhere in this module. It's called on the combatant's own
// Combat, unlike Actor#rollInitiative, which always uses game.combat (the viewed
// encounter, which needn't be the one the combatant was added to).
const pendingByCombat = new Map(); // combat id -> { combat, ids: Set, timer }

function flush(entry) {
  pendingByCombat.delete(entry.combat.id);
  const ids = new Set();
  for (const id of entry.ids) {
    let combatant = entry.combat.combatants.get(id);
    // Same as Combat5e#rollNPC: a combatant in an explicit CombatantGroup rolls through
    // that group's active combatant.
    if (combatant?.group) combatant = combatant.group.activeCombatant ?? combatant;
    // Already rolled by now — e.g. dnd5e copying an existing group member's initiative.
    if (combatant && (combatant.initiative == null)) ids.add(combatant.id);
  }
  if (!ids.size) return;
  entry.combat.rollInitiative([...ids]).catch((err) => {
    console.error(`${MODULE_ID} | auto-npc-initiative: rollInitiative failed:`, err);
  });
}

Hooks.on("createCombatant", (combatant) => {
  if (!shouldHandleFeature("enableAutoNpcInitiative")) return;
  if (combatant.initiative != null) return;
  if (!isGmControlledActor(combatant.actor)) return;

  const combat = combatant.combat ?? combatant.parent;
  if (!combat) return;

  let entry = pendingByCombat.get(combat.id);
  if (!entry) {
    entry = { combat, ids: new Set(), timer: null };
    pendingByCombat.set(combat.id, entry);
  }
  entry.ids.add(combatant.id);
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => flush(entry), BATCH_DELAY_MS);
});
