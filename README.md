# Auto Roller 5e

A FoundryVTT automation module for the **dnd5e** system, built to speed up running a game as a GM without adding unnecessary complexity or extra steps to the system's existing workflows.

Each feature hooks into the standard dnd5e activity lifecycle and automates a step as a side effect, leaving vanilla chat cards and player workflows untouched wherever possible.

## Features

### Automatic Damage Rolls (GM-only)

Based on [Auto Damage Rolls](https://gitlab.com/injustfr/dnd-auto-damage-rolls) by Injust (MIT licensed), with one behavioral change: **damage is only auto-rolled when the acting user is a GM.**

- **Attack activities** — after a hit is detected, rolls damage automatically (critical on a crit, normal otherwise). Misses and fumbles are skipped.
- **Save activities** — rolls damage immediately after the activity is used. When a target's save result is recorded, the damage card refreshes so dnd5e can pre-select the correct damage application (half / full / none).
- **Damage-only activities** — rolls damage immediately after use, unless dnd5e already rolled it as part of the usage flow.

All damage messages are linked to their originating usage message via the standard `originatingMessage` flag, so dnd5e's apply-damage targeting works normally.

**Why GM-only:** these hooks run locally in the browser of whichever user performs the activity. Restricting the auto-roll to GM-performed actions means it speeds up the GM's own turns (e.g. running NPCs/monsters) while leaving players' own attack/damage rolls exactly as vanilla dnd5e produces them — no change to player-facing workflows.

### Automatic Damage Rolls for Players (optional)

A separate, opt-in mirror of the feature above for players' own characters: automatically triggers the damage roll after a hit or a damage/save activity, instead of requiring a manual click on the Damage button. Unlike the GM version, it never skips the roll dialog — the usual advantage/bonus prompt still appears, so a player keeps exactly the same control over their own roll they'd have clicking the button manually; this feature only removes the extra click, not any choice.

Each player enables this for themselves (it doesn't affect anyone else), and it doesn't touch GM-performed activities at all — those remain the GM-only feature above. Whether a miss also triggers an auto-roll is controlled separately by the GM for the whole table (see Settings) — fumbles always skip it regardless.

### Automatic Saving Throws (GM-controlled targets only)

dnd5e has no built-in automation for *target* saving throws: when a save-requiring activity (e.g. a spell) is used against a group of creatures, someone still has to manually select the affected tokens and click the roll button for every single prompt. This feature rolls those saves automatically for any targeted actor that has no connected player owner — i.e. NPCs and monsters, not player characters — leaving player-controlled saves untouched.

- **Directly targeted activities** — targets are read from the activity's own recorded target list, so this covers single- and multi-target save activities exactly as the caster targeted them.
- **Area-of-effect activities** — dnd5e doesn't auto-target tokens under a placed area shape, so this checks which tokens actually fall inside the placed shape and rolls saves for the GM-controlled ones among them. If the casting token can be identified and the scene uses Foundry v14 Scene Levels, this is further constrained to tokens on the same level as the caster, so a spell on one floor of a multi-story building doesn't catch tokens directly above or below on a different story.
- If an activity allows a choice of ability (e.g. "Dexterity or Constitution"), the target's better save is used, matching the "your choice" wording of the rule.

Area placement is read from dnd5e's `Region`-based backend (the in-development 6.0.x branch, matching Foundry v14's Scene Regions framework, which absorbed the old `MeasuredTemplate` document type entirely). On dnd5e versions that still place areas as `MeasuredTemplate`s, area-of-effect saves won't auto-roll — only directly targeted activities will.

For area-of-effect activities, every affected token — not just the GM-controlled ones this module rolls saves for — is set as targeted using Foundry's normal targeting reticle, the same as if the caster had targeted them by hand, and both the damage card's "Apply" section and the activity card's "Effects" section are corrected to match. The reticle alone isn't enough: the auto-damage-rolls feature above can roll damage before the area is even placed (they're triggered independently), so the damage message frequently already exists with an empty target list baked in by the time this feature knows who's actually in the blast. When that happens, this feature updates that message's targets directly instead; the activity's own usage card (which the "Effects" section reads from) is always created before area placement finishes, so it's updated directly every time.

**Why GM-controlled, not GM-performed:** unlike the damage-roll hooks above, saving throws are triggered by document sync events that fire identically on every connected client, regardless of who used the activity — a player casting a spell at the GM's monsters is the common case. So this feature gates on whether the *target* has an active non-GM owner, not on who performed the roll, and only the table's single active GM account acts (to avoid duplicate rolls if more than one GM-level account is connected).

### Skip Roll Configuration Prompts (optional)

Attack rolls and saving throws normally show a dialog for picking advantage/normal/disadvantage and adding a situational bonus before the roll happens. When enabled, this setting skips that dialog for GM-performed attack rolls and for this module's auto-rolled saving throws, rolling with default values instead — removing another manual step from the GM's turn. Player-triggered rolls are never affected.

This is separate from the two features above and can be toggled independently — for example, keep auto-rolling damage and saves, but still see the prompt so you can apply situational advantage/disadvantage by hand.

### Skip Activity Configuration Prompts (optional)

Using an activity normally shows a dialog for spell scaling/upcast level, beginning concentration, resource consumption, and area-template creation — one dialog covering all of them. When enabled, this setting skips it for GM-performed activity use, proceeding with default values (base level, standard consumption, concentration begun automatically if required) instead of stopping to ask. Interactive area-template placement itself isn't affected — that's a separate step that still happens normally, so the area-of-effect save automation above keeps working. Player-triggered activity use is never affected.

### Anchor Self-Range Cone/Ray Templates (optional, requires [lib-wrapper](https://foundryvtt.com/packages/lib-wrapper))

A cone or ray/line template for an activity with range Self only ever makes sense originating from the caster, but dnd5e still places it as a freely-draggable shape by default — requiring a manual correction every time. When enabled, this anchors the template to the placing user's own token border and has it follow the token as the mouse moves, instead.

Unlike every other feature in this module, this one isn't GM-gated and isn't a world setting — it's a per-user setting (Foundry's "user" scope, distinct from "client": scoped to the user's account within this world, not shared with whoever else happens to use the same browser), since it only affects templates that user personally places and has no downside for anyone, GM or player. It's also unlike every other feature in another way: it works by patching a dnd5e placement method rather than only reacting to hooks — dnd5e's own placement-preview code has no hook that fires during mouse movement, so there's no way to influence it without doing so. That's why it's off by default: it's a more invasive kind of change than the rest of this module, worth enabling once you've confirmed it behaves well alongside your other modules. This targets the `AbilityTemplate`/`MeasuredTemplate`-based placement flow used by dnd5e's current stable releases; it will need revisiting once the in-development 6.0.x branch's `Region`-based placement (mentioned above) ships.

### Cascade Turns for Grouped Combatants (optional)

The combat tracker already visually groups combatants that share an unlinked token's source actor — e.g. five identical goblins dropped onto the scene. When enabled, every member of that group except the last is automatically skipped straight through, landing on a normal, un-skipped turn only for the group's final member — instead of requiring a manual click through each identical, uninteresting turn. Only the last member's turn gets a real pause because recharge rolls, legendary actions, and other start-of-turn effects need one to actually be seen and used, not just to fire and vanish in a rapid, back-to-back chain.

This extends dnd5e's own grouping concept rather than inventing a separate one — it reuses the exact same "same source actor" definition the tracker's own visual grouping already uses. Since group membership always shares one initiative slot, a group can never span a round boundary, and the skip is bounded by the group's own size, so a combat made up entirely of one group still reaches its last member and stops rather than cascading forever.

## Settings

- **Auto-Roll Damage** (world setting, default **on**)
- **Auto-Roll My Damage** (per-user setting, default **on** — each player enables it for their own rolls; the usual roll dialog is never skipped, so nothing about their control over the roll changes)
- **Only Auto-Roll Player Damage on a Hit** (world setting, default **on** — turn off to have players' auto-rolled damage trigger even on a miss)
- **Auto-Roll Saving Throws** (world setting, default **on**)
- **Skip Roll Configuration Prompts** (world setting, default **off** — it removes the chance to apply situational advantage/disadvantage per roll, so it's opt-in)
- **Skip Activity Configuration Prompts** (world setting, default **off** — it removes the chance to choose things like upcasting a spell or opting out of resource consumption, so it's opt-in)
- **Anchor Self-Range Cone/Ray Templates** (per-user setting, default **off** — requires lib-wrapper and patches a dnd5e method rather than only reacting to hooks, so it's opt-in; each player and the GM enable it for themselves)
- **Cascade Turns for Grouped Combatants** (world setting, default **off** — a newer, more structural change to the combat flow than the module's other automations, worth trying out before leaving on)

## Installation

Requires the [lib-wrapper](https://foundryvtt.com/packages/lib-wrapper) module (used only by the optional Anchor Self-Range Cone/Ray Templates feature above, but declared as a dependency so it's installed and ready if you turn that setting on).

Paste the manifest URL into the Foundry module installer:

```
https://github.com/Flightless-Birb/auto-roller-5e/releases/latest/download/module.json
```

## Compatibility

| Software | Version |
|---|---|
| Foundry VTT | v14 |
| dnd5e system | 4.0.0 – 5.3.x |

## Credits

The automatic damage roll feature is adapted from [Auto Damage Rolls](https://gitlab.com/injustfr/dnd-auto-damage-rolls) by Injust, used under the MIT license.

## License

MIT — see [LICENSE](LICENSE).
