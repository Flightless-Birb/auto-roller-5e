// Shared helpers for patching a dnd5e 6.0 chat message's system.targets after the fact —
// used by every feature that corrects a card's recorded targets rather than relying on
// whatever the caster actually had targeted/selected when the activity was used.

// Mirrors TargetsField.getDescriptors()'s shape ({ name, img, actor, token, ac }, dnd5e
// 6.0's replacement for the old getTargetDescriptors util) so patched system data looks
// identical to what dnd5e itself would have written had the caster targeted these tokens
// by hand. Takes a token (placeable or TokenDocument — area targets are resolved from the
// region's scene, which needn't be the one on screen) rather than just its actor, since
// the schema records the actor and token UUIDs as two separate fields.
export function targetDescriptor(token) {
  const doc = token?.document ?? token;
  const actor = doc?.actor;
  if (!actor?.uuid || !doc?.uuid) return null;
  const ac = actor.statuses?.has("coverTotal") ? null : (actor.system?.attributes?.ac?.value ?? null);
  return { name: actor.name, img: actor.img, actor: actor.uuid, token: doc.uuid, ac };
}

// RecordedTargetsElement (dnd5e 6.0's target-pill list, shared by the usage and damage
// cards — client/applications/components/recorded-targets.mjs) runs its targetingMode
// setter every time it connects, forcing "selected" whenever the message has no targets
// and caching the result on message._targetState.mode, which every later render reuses.
// So any render of a card while its targets are still empty — its first render, or a
// refresh dnd5e triggers when a save is rolled against it before an area's targets are
// filled in — locks it into "selected", which lists canvas.tokens.controlled instead of
// system.targets ("No Targets" unless the viewer happens to have tokens selected).
//
// The mode toggle is disabled while a card has no targets, so a "selected" cached during
// an empty render can never be a user's choice. This resets it exactly once, at the first
// render after targets appear — before the element connects and reads the cache, on
// every client — and leaves any later manual toggle alone.
//
// A card rendering for the first time (no cached mode of its own) also borrows its
// originating card's cached mode, so a damage card created with targets still inherits a
// usage card's "selected" lock if the usage card hasn't re-rendered with its targets yet.
// That inherited lock is pre-empted the same way.
const renderedWithoutTargets = new Set();

Hooks.on("renderChatMessageHTML", (message) => {
  const targets = message.system?.targets;
  const state = message._targetState;
  if (!Array.isArray(targets) || !state) return;
  if (!targets.length) {
    renderedWithoutTargets.add(message.id);
    return;
  }

  if (renderedWithoutTargets.delete(message.id)) {
    if (state.mode === "selected") state.mode = "targeted";
    return;
  }

  if (!state.mode) {
    const origin = message.getOriginatingMessage?.();
    if (origin && (origin !== message) && renderedWithoutTargets.has(origin.id)) state.mode = "targeted";
  }
});

Hooks.on("deleteChatMessage", (message) => renderedWithoutTargets.delete(message.id));

// For copies of the card already on screen when targets are patched in. Every copy is
// updated (the chat log, a popped-out log, and the chat notification area can each hold
// one), and the setter re-checks hasRecordedTargets itself.
export function fixTargetDisplayMode(message) {
  if (message?._targetState) message._targetState.mode = "targeted";
  for (const el of document.querySelectorAll(`[data-message-id="${message.id}"] recorded-targets`)) {
    el.targetingMode = "targeted";
  }
}
