import { MODULE_ID } from "./constants.mjs";

// Whether the current client is the table's single designated "active" GM.
// Prevents double-firing automation when two GM-level accounts are connected at once.
export function isActiveGM() {
  return game.user.id === game.users.activeGM?.id;
}

// True when no connected non-GM user owns this actor. Stricter than game.user.isGM:
// several hooks fire on every client regardless of who triggered the underlying action,
// so the actor's own ownership — not who's currently clicking — has to gate automation
// that would otherwise auto-roll for a player's character.
export function isGmControlledActor(actor) {
  if (!actor) return false;
  return !game.users.some((u) => u.active && !u.isGM && actor.testUserPermission(u, "OWNER"));
}

// Shared gate for every hook-reactive feature in this module: only the table's single
// active GM acts (isActiveGM, above), and only when the relevant world/user setting is
// on. Every feature file previously inlined this same check independently; centralized
// here so the rule can't silently drift between files.
export function shouldHandleFeature(key) {
  return game.user.isGM && isActiveGM() && game.settings.get(MODULE_ID, key);
}

// dnd5e's own Combatant5e#getGroupingKey() is what the combat tracker already uses to
// visually cluster combatants together — reusing it here means every feature that cares
// about "same group" follows exactly whatever dnd5e itself considers that to mean,
// whatever that ends up being. As of dnd5e 6.0 that's: an explicit CombatantGroup if the
// combatant belongs to one, otherwise a key derived from the token + initiative if the
// world setting "initiativeGroupCombatants" is on (default true), otherwise null (no
// grouping at all).
export function groupingKey(combatant) {
  return combatant?.getGroupingKey?.() ?? null;
}
