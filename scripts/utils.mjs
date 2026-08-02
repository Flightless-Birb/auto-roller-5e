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
