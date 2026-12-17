import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { groupingKey, registerWrapper, shouldHandleFeature } from "../utils.mjs";

const ROLL_DELAY_MS = 50;

// True when `combatant` is the last member of its group in turn order that isn't
// defeated — the point where the cascade stops and hands control back for a normal turn.
// Recharge rolls, legendary actions, and start-of-turn effects all need a real pause to be
// seen and used, not just to fire and vanish in a rapid, 50ms-apart chain, so only that
// member gets one; every other member (including defeated ones after it) is skipped
// straight through. Counting only living members means a dead last member can't take the
// group's turn and leave it with none.
function isLastInGroup(combat, combatant, key) {
  const turns = combat.turns;
  let lastIndex = -1;
  for (let i = 0; i < turns.length; i++) {
    if ((groupingKey(turns[i]) === key) && !turns[i].isDefeated) lastIndex = i;
  }
  return turns.indexOf(combatant) === lastIndex;
}

// Reset whenever a turn change isn't part of an active cascade, so a cap left over
// from a previous group's cascade can never bleed into a later, unrelated one.
let cascadeCount = 0;

// Only a forward turn change continues a cascade. combatTurnChange also fires for
// "Previous Turn", and cascading then would bounce the GM straight back out of a group
// they were stepping back into.
function isForward(prior, current) {
  if (!prior) return true;
  if (current.round !== prior.round) return current.round > prior.round;
  return current.turn > prior.turn;
}

// combatTurnChange (Foundry v14) fires on every client, after the Combat document's
// update has already been applied. Gating on the single active GM avoids a multi-GM
// table each independently continuing the same cascade.
Hooks.on("combatTurnChange", (combat, prior, current) => {
  if (!shouldHandleFeature("enableCascadeEndTurn")) return;
  if (!current) return;
  if (!isForward(prior, current)) {
    cascadeCount = 0;
    return;
  }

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

// --- Going back -----------------------------------------------------------------------------

// Previous Turn mirrors the cascade: from any member of a group, it goes back past the
// whole group to the combatant before it, rather than stepping onto members the cascade
// skipped on the way forward. Holding Shift while clicking Previous Turn steps back one
// combatant at a time instead, e.g. to revisit a skipped member.
//
// Core's Combat#previousTurn always steps back exactly one turn; this replaces only the
// target turn, with the same update, options, and combatTurn hook core uses. Grouped
// combatants sit together in the turn order (they share an initiative), so the group is
// the run of adjacent combatants with the same grouping key.
async function previousTurn(wrapped, ...args) {
  if (!isFeatureEnabled("enableCascadeEndTurn") || game.keyboard?.isModifierActive("SHIFT")) return wrapped(...args);
  if ((this.round === 0) || !this.turns.length || !Number.isInteger(this.turn)) return wrapped(...args);

  const key = groupingKey(this.combatant);
  if (!key) return wrapped(...args);

  let first = this.turn;
  while ((first > 0) && (groupingKey(this.turns[first - 1]) === key)) first--;
  if (first === this.turn) return wrapped(...args);
  if (first === 0) return this.previousRound();

  const target = first - 1;
  const advanceTime = this.getTimeDelta(this.round, this.turn, this.round, target);
  const updateData = { round: this.round, turn: target };
  const updateOptions = { direction: -1, worldTime: { delta: advanceTime } };
  Hooks.callAll("combatTurn", this, updateData, updateOptions);
  await this.update(updateData, updateOptions);
  return this;
}

Hooks.once("init", () => {
  registerWrapper("foundry.documents.Combat.prototype.previousTurn", previousTurn, "MIXED");
});
