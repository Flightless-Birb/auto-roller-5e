import { MODULE_ID } from "../constants.mjs";
import { shouldHandleFeature } from "../utils.mjs";
import { targetDescriptor, fixTargetDisplayMode } from "../chat-target-utils.mjs";

// A range-self activity with no area template (Shield, Absorb Elements, Rage, etc.) can
// only ever logically affect its caster — but dnd5e still records whatever the caster
// actually had targeted/selected at the time (often nothing, or leftover targets from a
// previous action), leaving the GM to manually fix the target list before applying its
// effects/damage. This forces it to just the caster instead, on every client that will
// ever need to act on it.
//
// Gated the same way as every other reactive feature here (shouldHandleFeature: only the
// table's single active GM client acts, avoiding duplicate/racing writes with more than
// one GM account connected) but deliberately NOT restricted to GM-controlled actors —
// unlike this module's roll automations, this only corrects what's displayed on the GM's
// own client, regardless of who cast the activity, since the GM is the one who'll apply
// its effects/damage either way.
function isSelfOnlyActivity(activity) {
  if (activity?.range?.units !== "self") return false;
  // Self-range area activities (Burning Hands, Thunderwave, etc.) still need their real,
  // placed-area targets — only a bare self-range activity with no template affects just
  // the caster.
  if (activity.target?.template?.type) return false;
  // An activity whose "affects" names some other kind of target (allies, enemies, a
  // number of creatures) keeps whatever the caster actually targeted.
  const affects = activity.target?.affects?.type;
  return !affects || (affects === "self");
}

// The token that used the activity, from the card's own speaker — reliable even when the
// GM is viewing another scene, and the right one for a linked actor with several tokens.
function casterToken(message, activity) {
  return message.getAssociatedToken?.()
    ?? activity.actor?.token
    ?? activity.actor?.getActiveTokens(false, true)[0];
}

Hooks.on("createChatMessage", (message) => {
  if (!shouldHandleFeature("enableSelfRangeAutoTarget")) return;
  if (message.type !== "usage" && message.type !== "damage") return;

  const activityUuid = message.system?.activity?.uuid;
  if (!activityUuid) return;

  const activity = fromUuidSync(activityUuid);
  if (!isSelfOnlyActivity(activity)) return;

  const token = casterToken(message, activity);
  const descriptor = token ? targetDescriptor(token) : null;
  if (!descriptor) return;

  const current = message.system?.targets;
  if (current?.length === 1 && current[0]?.token === descriptor.token) return;

  message.update({ "system.targets": [descriptor] })
    .then(() => fixTargetDisplayMode(message))
    .catch((err) => console.error(`${MODULE_ID} |`, err));
});
