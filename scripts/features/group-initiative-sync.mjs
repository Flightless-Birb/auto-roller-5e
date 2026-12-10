import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { groupingKey, shouldHandleFeature } from "../utils.mjs";

const SETTING_KEY = "syncGroupInitiative";

// When one combatant's initiative changes, gives every other member of its initiative
// group the same new value, so the group stays together in the tracker.
//
// Group membership has to be read *before* the change: unless combatants are in an
// explicit CombatantGroup, dnd5e's grouping key (Combatant5e#getGroupingKey) includes the
// combatant's initiative, so after the change the edited combatant no longer matches its
// old group. preUpdateCombatant (run by whoever makes the change) records each changed
// combatant's old key in the update's options, which every client receives with the
// update; the active GM then updates the rest of that group.
//
// A combatant with no initiative yet has no grouping key, so first rolls are untouched —
// dnd5e's own group initiative roll already handles those.

Hooks.on("preUpdateCombatant", (combatant, changed, options) => {
  if (!("initiative" in changed) || options[MODULE_ID]?.groupSync) return;
  if (!isFeatureEnabled(SETTING_KEY)) return;
  const key = groupingKey(combatant);
  // Keyed by combatant, since one batched update shares a single options object.
  if (key) foundry.utils.setProperty(options, `${MODULE_ID}.groupKeys.${combatant.id}`, key);
});

Hooks.on("updateCombatant", (combatant, changed, options) => {
  if (!("initiative" in changed) || options[MODULE_ID]?.groupSync) return;
  if (!shouldHandleFeature(SETTING_KEY)) return;

  const key = options[MODULE_ID]?.groupKeys?.[combatant.id];
  const combat = combatant.parent;
  if (!key || !combat) return;

  // The other members still carry the old initiative, so they still have the old key.
  // Members already at the new value (e.g. changed in the same batch) are skipped.
  const initiative = combatant.initiative;
  const updates = combat.combatants
    .filter((c) => (c !== combatant) && (groupingKey(c) === key) && (c.initiative !== initiative))
    .map((c) => ({ _id: c.id, initiative }));
  if (!updates.length) return;

  combat.updateEmbeddedDocuments("Combatant", updates, { turnEvents: false, [MODULE_ID]: { groupSync: true } })
    .catch((err) => console.error(`${MODULE_ID} | group-initiative-sync:`, err));
});
