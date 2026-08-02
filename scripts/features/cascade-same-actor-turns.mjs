import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { isActiveGM } from "../utils.mjs";

const ROLL_DELAY_MS = 50;

// dnd5e's own Combatant5e#getGroupingKey() (dnd5e.mjs ~79289) is what the combat
// tracker already uses to visually cluster combatants sharing an unlinked token's
// source actor (same token.baseActor.id, same initiative, same disposition) — it
// returns null for linked tokens, which never group. Reusing it here means this
// feature follows exactly whatever dnd5e itself considers "the same group."
function groupingKey(combatant) {
  return combatant?.getGroupingKey?.() ?? null;
}

// True when `combatant` is the last member of its group in turn order — the point
// where the cascade stops and hands control back for a normal turn. Recharge rolls,
// legendary actions, and start-of-turn effects all need a real pause to be seen and
// used, not just to fire and vanish in a rapid, 50ms-apart chain, so only the group's
// final member gets one; every earlier member is skipped straight through.
function isLastInGroup(combat, combatant, key) {
  const turns = combat.turns;
  let lastIndex = -1;
  for (let i = 0; i < turns.length; i++) {
    if (groupingKey(turns[i]) === key) lastIndex = i;
  }
  return turns.indexOf(combatant) === lastIndex;
}

// Reset whenever a turn change isn't part of an active cascade, so a cap left over
// from a previous group's cascade can never bleed into a later, unrelated one.
let cascadeCount = 0;

// combatTurnChange (Foundry v14) fires on every client, after the Combat document's
// update has already been applied. Gating on the single active GM avoids a multi-GM
// table each independently continuing the same cascade.
Hooks.on("combatTurnChange", (combat, prior, current) => {
  if (!game.user.isGM || !isActiveGM()) return;
  if (!isFeatureEnabled("enableCascadeEndTurn")) return;

  const currentCombatant = combat.combatants.get(current.combatantId);
  const key = groupingKey(currentCombatant);
  if (!key) {
    cascadeCount = 0;
    return;
  }

  const groupSize = combat.turns.reduce((n, c) => n + (groupingKey(c) === key ? 1 : 0), 0);

  // A "group" of one behaves normally — nothing to cascade past. Likewise once the
  // current combatant is the group's last member, stop: this is its real turn.
  if (groupSize <= 1 || isLastInGroup(combat, currentCombatant, key)) {
    cascadeCount = 0;
    return;
  }

  // Belt-and-suspenders safety cap: isLastInGroup is provably reached within groupSize
  // steps on its own, but this guards against that assumption ever breaking (e.g. a
  // future dnd5e change to getGroupingKey's semantics) rather than risking a runaway
  // cascade.
  cascadeCount++;
  if (cascadeCount > combat.combatants.size) {
    console.warn(`${MODULE_ID} | cascade-same-actor-turns: safety limit reached, stopping cascade`);
    cascadeCount = 0;
    return;
  }

  setTimeout(() => {
    combat.nextTurn().catch((err) => console.error(`${MODULE_ID} |`, err));
  }, ROLL_DELAY_MS);
});
