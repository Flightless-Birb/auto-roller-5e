// Shared helpers for patching a dnd5e 6.0 chat message's system.targets after the fact —
// used by every feature that corrects a card's recorded targets rather than relying on
// whatever the caster actually had targeted/selected when the activity was used.

// Mirrors TargetsField.getDescriptors()'s shape ({ name, img, actor, token, ac }, dnd5e
// 6.0's replacement for the old getTargetDescriptors util) so patched system data looks
// identical to what dnd5e itself would have written had the caster targeted these tokens
// by hand. Takes the token placeable itself (not just its actor) since the schema now
// records the actor and token UUIDs as two separate fields rather than one ambiguous uuid.
export function targetDescriptor(token) {
  const actor = token?.actor;
  if (!actor?.uuid || !token?.document?.uuid) return null;
  const ac = actor.statuses?.has("coverTotal") ? null : (actor.system?.attributes?.ac?.value ?? null);
  return { name: actor.name, img: actor.img, actor: actor.uuid, token: token.document.uuid, ac };
}

// RecordedTargetsElement (dnd5e 6.0's target-pill list, shared by the usage and damage
// cards — client/applications/components/recorded-targets.mjs) locks in a "targeted" vs
// "selected" display mode the first time it renders, and caches that choice on
// message._targetState.mode — which survives every later re-render of the same message.
// A message patched with targets *after* its first render (system.targets was empty or
// wrong at that first render) sees !hasRecordedTargets at that point and locks in
// "selected" mode — meaning it reads canvas.tokens.controlled from then on, not
// system.targets, no matter how correctly it's patched afterward.
//
// Resetting the cached mode (message._targetState.mode = "") before writing
// system.targets was the first fix attempted here, on the theory that update()'s own
// internal re-render would then re-evaluate correctly against the fresh data. Confirmed
// live that this isn't reliable: logging showed the cached mode was already "selected"
// again by the time our own .then() callback ran, despite system.targets being correctly
// populated by then — the re-render triggered by the update races ahead of that same
// update's data actually settling, a timing race inside Foundry's own update/render
// pipeline that can't be out-ordered from outside it by resetting a cache beforehand.
//
// What does work: once the update has actually resolved (system.targets confirmed
// populated at that point), directly set .targetingMode on the *live, currently
// connected* element, if one exists. Unlike the cached mode, that setter re-evaluates
// hasRecordedTargets fresh every time it's invoked — by now it's true, so it locks
// "targeted" correctly and rebuilds the target list itself, without waiting on (or
// racing) another render.
export function fixTargetDisplayMode(message) {
  if (message?._targetState) message._targetState.mode = "";
  const el = document.querySelector(`[data-message-id="${message.id}"] recorded-targets`);
  if (el) el.targetingMode = "targeted";
}
