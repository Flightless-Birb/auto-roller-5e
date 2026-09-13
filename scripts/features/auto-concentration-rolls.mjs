import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { isGmControlledActor, shouldHandleFeature } from "../utils.mjs";

const ROLL_DELAY_MS = 50;

// Actor5e#challengeConcentration creates a message of type "prompt" (PromptMessageData)
// whose system.buttons array holds structured descriptors like {dc, type: "concentration",
// ability?} — dnd5e 6.0's replacement for the old flag-less, content-only roll-request
// card this used to have to DOMParser its way through (there was no message.getFlag(...)
// marker at all pre-6.0). Reading the button descriptor directly is both simpler and more
// robust than parsing rendered HTML.
function parseConcentrationChallenge(message) {
  if (message.type !== "prompt") return null;

  const button = message.system?.buttons?.find((b) => b.type === "concentration");
  if (!button) return null;

  return {
    ability: button.ability || undefined,
    target: Number.isFinite(button.dc) ? button.dc : undefined,
  };
}

// createChatMessage fires on every client, since dnd5e's own challengeConcentration
// runs from Actor#_onUpdate (whenever HP changes) rather than from whoever applied the
// damage — a player damaging the GM's concentrating monster is the common case, so this
// gates on the target actor's ownership, not on who's client processed the update,
// mirroring auto-save-rolls.mjs.
Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("enableAutoRollConcentration")) return;

  const challenge = parseConcentrationChallenge(message);
  if (!challenge) return;

  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!isGmControlledActor(actor)) return;
  if (typeof actor.rollConcentration !== "function") return;

  // rollConcentration(config, dialog, message) internally delegates to
  // rollSavingThrow — same dialog.configure=false idiom as rollSaveForActor.
  const dialog = isFeatureEnabled("skipRollConfigDialog") ? { configure: false } : {};

  setTimeout(() => {
    actor.rollConcentration(challenge, dialog).catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
