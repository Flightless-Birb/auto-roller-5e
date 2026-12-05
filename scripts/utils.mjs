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

// Most recent chat message matching `predicate`, scanning newest-first.
export function findLastMessage(predicate) {
  const msgs = game.messages.contents;
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (predicate(msgs[i])) return msgs[i];
  }
  return undefined;
}

// Whether a usage card already has a save attached for this token. dnd5e's message
// registry (ChatMessage5e#getAssociatedRolls) tracks every message by its system.origin,
// and is updated in prepareData, so it's already current inside createChatMessage hooks.
export function usageHasSaveFrom(usage, tokenUuid) {
  if (!usage || !tokenUuid) return false;
  return usage.getAssociatedRolls("save").some((m) => m.getAssociatedToken()?.uuid === tokenUuid);
}

// lib-wrapper is a hard dependency in module.json, so Foundry won't enable this module
// without it — this only guards against it failing to initialize, and reports that the
// same way for every wrapper instead of some failing silently.
export function registerWrapper(target, fn, type) {
  if (typeof libWrapper === "undefined") {
    console.error(`${MODULE_ID} | lib-wrapper is not active; could not wrap ${target}.`);
    return;
  }
  libWrapper.register(MODULE_ID, target, fn, type);
}
