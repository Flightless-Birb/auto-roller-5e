# Auto Roller 5e

A FoundryVTT automation module for the **dnd5e** system, built to speed up running a game as a GM without adding unnecessary complexity or extra steps to the system's existing workflows.

Each feature hooks into the standard dnd5e activity lifecycle and automates a step as a side effect, leaving vanilla chat cards and player workflows untouched wherever possible.

## Features

### Automatic Damage Rolls (GM-only)

Based on [Auto Damage Rolls](https://gitlab.com/injustfr/dnd-auto-damage-rolls) by Injust (MIT licensed), with one behavioral change: **damage is only auto-rolled when the acting user is a GM.**

- **Attack activities** — after a hit is detected, rolls damage automatically (critical on a crit, normal otherwise). Fumbles are always skipped; whether a miss also rolls damage is controlled by the "Only Auto-Roll GM Damage on a Hit" setting (default **on**, matching the player-side setting of the same shape).
- **Save activities** — rolls damage immediately after the activity is used, before any targets have necessarily saved yet. dnd5e's own damage card natively pre-selects each target's Apply Damage multiplier once their save result comes in (see the saving-throws feature below), so this module doesn't need to do anything further once the damage message exists.
- **Damage-only activities** — rolls damage immediately after use, unless dnd5e already rolled it as part of the usage flow.

All damage messages are linked to their originating usage message via dnd5e's own `system.origin` field, so dnd5e's apply-damage targeting works normally.

**Why GM-only:** these hooks run locally in the browser of whichever user performs the activity. Restricting the auto-roll to GM-performed actions means it speeds up the GM's own turns (e.g. running NPCs/monsters) while leaving players' own attack/damage rolls exactly as vanilla dnd5e produces them — no change to player-facing workflows.

### Automatic Damage Rolls for Players (optional)

A separate, opt-in mirror of the feature above for players' own characters: automatically triggers the damage roll after a hit or a damage/save activity, instead of requiring a manual click on the Damage button. Unlike the GM version, it never skips the roll dialog — the usual advantage/bonus prompt still appears, so a player keeps exactly the same control over their own roll they'd have clicking the button manually; this feature only removes the extra click, not any choice.

Each player enables this for themselves (it doesn't affect anyone else), and it doesn't touch GM-performed activities at all — those remain the GM-only feature above. Whether a miss also triggers an auto-roll is controlled separately by the GM for the whole table (see Settings) — fumbles always skip it regardless.

### Automatic Saving Throws (GM-controlled targets only)

dnd5e has no built-in automation for *target* saving throws: when a save-requiring activity (e.g. a spell) is used against a group of creatures, someone still has to manually select the affected tokens and click the roll button for every single prompt. This feature rolls those saves automatically for any targeted actor that has no connected player owner — i.e. NPCs and monsters, not player characters — leaving player-controlled saves untouched.

- **Directly targeted activities** — targets are read from the activity's own recorded target list, so this covers single- and multi-target save activities exactly as the caster targeted them.
- **Area-of-effect activities** — dnd5e doesn't auto-target tokens under a placed area shape, so this checks which tokens actually fall inside the placed shape and rolls saves for the GM-controlled ones among them. If the casting token can be identified and the scene uses Foundry v14 Scene Levels, this is further constrained to tokens on the same level as the caster, so a spell on one floor of a multi-story building doesn't catch tokens directly above or below on a different story.
- If an activity allows a choice of ability (e.g. "Dexterity or Constitution"), the target's better save is used, matching the "your choice" wording of the rule.

Area placement is read from dnd5e's `Region`-based backend (`TemplatePlacement`, matching Foundry v14's Scene Regions framework, which absorbed the old `MeasuredTemplate` document type entirely).

For area-of-effect activities, every affected token — not just the GM-controlled ones this module rolls saves for — is set as targeted using Foundry's normal targeting reticle, the same as if the caster had targeted them by hand, and both the damage card's "Apply" section and the activity card's "Effects" section are corrected to match. The reticle alone isn't enough: the auto-damage-rolls feature above can roll damage before the area is even placed (they're triggered independently), so the damage message frequently already exists with an empty target list baked in by the time this feature knows who's actually in the blast. When that happens, this feature updates that message's targets directly instead; the activity's own usage card (which the "Effects" section reads from) is always created before area placement finishes, so it's updated directly every time.

**Why GM-controlled, not GM-performed:** unlike the damage-roll hooks above, saving throws are triggered by document sync events that fire identically on every connected client, regardless of who used the activity — a player casting a spell at the GM's monsters is the common case. So this feature gates on whether the *target* has an active non-GM owner, not on who performed the roll, and only the table's single active GM account acts (to avoid duplicate rolls if more than one GM-level account is connected).

Saves wait for damage before rolling only in the one case where that's fast and predictable: the caster is GM-controlled and the GM's own damage auto-roll (above) is enabled, which rolls with no dialog and no human interaction. In every other case — a player's own auto-rolled damage (their roll dialog still appears, so there's no telling how long that takes) or a plain manual "Roll Damage" click from anyone at any point — saves roll immediately instead of guessing at a wait.

Each auto-rolled save is stamped with the same `system.origin` link back to its usage message that a manually-clicked save gets, which is what lets dnd5e's own damage card correctly recognize and account for it: dnd5e 6.0 natively pre-selects each target's Apply Damage multiplier once their save result is known, based on the activity's "Damage on Save" setting (no damage / half damage — full needs no change, since that's the card's default anyway). This module doesn't do anything extra for that anymore — it's dnd5e's own behavior now, and it works the same for both this module's auto-rolled saves and anyone's manual ones.

### Automatic Concentration Checks (GM-controlled targets only)

When a GM-controlled NPC or monster that's concentrating on an effect takes damage, dnd5e prompts a concentration check but still requires someone to click it. When enabled, this feature rolls that check automatically the moment the prompt appears, the same way the saving-throw feature above rolls target saves — leaving player characters' own concentration checks untouched, since those should stay in the player's hands.

Like the saving-throw feature, this reacts to a chat message that's synced to every client rather than to who caused the damage, so it gates on the concentrating actor's ownership (no connected non-GM owner) rather than on who dealt the damage, and only the table's single active GM account acts to avoid duplicate rolls.

### Auto-Target Self for Self-Range Activities (on by default)

An activity with a range of Self and no area template (Shield, Rage, Absorb Elements, and similar) can only ever logically affect its caster, but dnd5e still records whatever the caster actually had targeted or selected at the moment they used it — often nothing, or leftover targets from a previous action — leaving the GM to manually retarget before applying its effects or damage. When enabled, this forces that activity's chat card to record just the token that used it, ignoring whatever else was or wasn't targeted.

Unlike this module's roll automations, this isn't restricted to GM-controlled casters — a player forgetting to target themselves for a self-buff is the common case this fixes — since it only corrects what's shown on the GM's own client (the one that will apply the activity's effects/damage either way), not who's allowed to act. Self-range activities that *do* have an area template (Burning Hands, Thunderwave, and other cone/sphere-from-self spells) are untouched — those still need their real, placed-area targets, which the saving-throw automation above already handles.

### Skip Roll Configuration Prompts (optional)

Attack rolls and saving throws normally show a dialog for picking advantage/normal/disadvantage and adding a situational bonus before the roll happens. When enabled, this setting skips that dialog for GM-performed attack rolls and for this module's auto-rolled saving throws, rolling with default values instead — removing another manual step from the GM's turn. Player-triggered rolls are never affected.

This is separate from the two features above and can be toggled independently — for example, keep auto-rolling damage and saves, but still see the prompt so you can apply situational advantage/disadvantage by hand.

### Skip Activity Configuration Prompts (optional)

Using an activity normally shows a dialog for spell scaling/upcast level, beginning concentration, resource consumption, and area-template creation — one dialog covering all of them. When enabled, this setting skips it for GM-performed activity use, proceeding with default values (base level, standard consumption, concentration begun automatically if required) instead of stopping to ask. Interactive area-template placement itself isn't affected — that's a separate step that still happens normally, so the area-of-effect save automation above keeps working. Player-triggered activity use is never affected.

### Anchor Self-Range Cone/Ray Templates (optional, requires [lib-wrapper](https://foundryvtt.com/packages/lib-wrapper))

A cone or ray/line template for an activity with range Self only ever makes sense originating from the caster, but dnd5e still places it as a freely-draggable shape by default — requiring a manual correction every time. When enabled, this anchors the template to the placing user's own token border and has it follow the token as the mouse moves, instead.

Unlike every other feature in this module, this one isn't GM-gated and isn't a world setting — it's a per-user setting (Foundry's "user" scope, distinct from "client": scoped to the user's account within this world, not shared with whoever else happens to use the same browser), since it only affects templates that user personally places and has no downside for anyone, GM or player. It's also unlike every other feature in another way: it works by patching a placement method rather than only reacting to hooks, since there's no hook that fires during mouse movement otherwise. That's why it's off by default: it's a more invasive kind of change than the rest of this module, worth enabling once you've confirmed it behaves well alongside your other modules.

This targets core Foundry's own `RegionLayer#placeRegions` — the shared placement tool behind dnd5e's `TemplatePlacement` API (and any other Region placement, by any module or system) — supplying a custom mouse-move handler only while a self-range cone/ray from an activity with this setting enabled is actively being placed, so it never affects unrelated Region placements. This intentionally patches a *core Foundry* method rather than a dnd5e one: dnd5e's own placement class for this (`AbilityTemplate`) is no longer called by anything in normal play as of dnd5e 6.0, replaced entirely by the Region-based flow this now targets instead.

### Cascade Turns for Grouped Combatants (optional)

The combat tracker already visually groups combatants that share an unlinked token's source actor — e.g. five identical goblins dropped onto the scene. When enabled, every member of that group except the last is automatically skipped straight through, landing on a normal, un-skipped turn only for the group's final member — instead of requiring a manual click through each identical, uninteresting turn. Only the last member's turn gets a real pause because recharge rolls, legendary actions, and other start-of-turn effects need one to actually be seen and used, not just to fire and vanish in a rapid, back-to-back chain.

This extends dnd5e's own grouping concept rather than inventing a separate one — it reuses the exact same "same source actor" definition the tracker's own visual grouping already uses. Since group membership always shares one initiative slot, a group can never span a round boundary, and the skip is bounded by the group's own size, so a combat made up entirely of one group still reaches its last member and stops rather than cascading forever.

### Ring-Highlight Grouped Combatants' Turn (optional)

While it's a grouped combatant's turn, tints every token ring in that group — not just whichever single member technically holds the turn — using Foundry's own Dynamic Token Ring system, restoring each token's original ring color once a different group (or an ungrouped combatant) takes over. Tokens without a ring enabled are left alone, since there's nothing to tint.

The default tint is orange, matching the standard combat ring color. If core Foundry's turn marker "Disposition Tint" option is turned on (`core.combatTrackerConfig.turnMarker.disposition`, including per-token overrides where a token's own turn marker mode is set to "Custom"), it uses disposition colors instead (green for player characters, light blue for other friendly tokens, yellow for neutral, red for hostile, purple for secret) so the highlight looks consistent with how your table already colors turn indicators.

Unlike the cosmetic tint approach this replaced, this writes a real, synced change to each token's ring color, so — like the turn-cascade feature above — it's a world setting gated to the GM, both for multi-GM safety and because updating another player's token needs real permission.

### Auto-Roll NPC Initiative (optional)

Rolls initiative automatically for GM-controlled NPCs and monsters the moment they're added to combat, instead of requiring a manual roll (or a click on the tracker's "Roll NPCs" button) for every group added. Player characters are never affected — they always roll their own initiative as normal.

Like the GM's own auto-rolled damage, this skips the roll straight past any configuration dialog (dnd5e's `Actor#rollInitiative`, as opposed to the dialog-driven `rollInitiativeDialog` the tracker's button uses, never shows one in the first place) — consistent with every other GM-side auto-roll in this module. A combatant that already has an initiative value by the time this fires (e.g. dnd5e's own initiative-group assignment for a combatant joining an existing group) is left alone rather than re-rolled.

### Token HUD Automation

Two independent, per-user opt-ins that make an edit made via one token's HUD (the popup toolbar that appears when you select a token) apply to every currently-selected token at once, instead of just the one the HUD happens to be bound to. Both default **off**, since they change a long-standing piece of core Foundry behavior — worth confirming they behave the way you expect before leaving them on.

- **Apply Elevation to All Selected Tokens** — entering an elevation value in the HUD applies the same edit to every other selected token too. A relative entry (e.g. `+5`/`-5`) is applied relative to each token's *own* current elevation, not forced to one identical absolute value — so a mixed-elevation group all shifts up or down together rather than being flattened to match whichever token you happened to click.
- **Apply Status Effects to All Selected Tokens** — clicking (or right-clicking, for the overlay icon) a status effect in the HUD applies that same toggle to every other selected token's actor too, in addition to the one the HUD is bound to.

Neither feature changes what happens with only one token selected, and both work purely on top of the existing HUD — no new dialogs or extra steps for the common single-token case.

## Settings

Rather than a single flat settings list, the module's entry in Foundry's Configure Settings adds three buttons, one per bucket, each opening a small dialog with just that bucket's toggles:

### GM Combat Automation

- **Auto-Roll Damage** (world setting, default **on**)
- **Only Auto-Roll GM Damage on a Hit** (world setting, default **on** — turn off to have the GM's auto-rolled damage trigger even on a miss)
- **Auto-Roll Saving Throws** (world setting, default **on**)
- **Auto-Roll Concentration Checks** (world setting, default **on**)
- **Auto-Target Self for Self-Range Activities** (world setting, default **on**)
- **Skip Roll Configuration Prompts** (world setting, default **off** — it removes the chance to apply situational advantage/disadvantage per roll, so it's opt-in)
- **Skip Activity Configuration Prompts** (world setting, default **off** — it removes the chance to choose things like upcasting a spell or opting out of resource consumption, so it's opt-in)

### Player Combat Automation

- **Auto-Roll My Damage** (per-user setting, default **on** — each player enables it for their own rolls; the usual roll dialog is never skipped, so nothing about their control over the roll changes)
- **Only Auto-Roll Player Damage on a Hit** (world setting, default **on** — turn off to have players' auto-rolled damage trigger even on a miss)
- **Anchor Self-Range Cone/Ray Templates** (per-user setting, default **off** — requires lib-wrapper and patches a dnd5e method rather than only reacting to hooks, so it's opt-in; each player and the GM enable it for themselves)

### Combat Tracker Automation

- **Cascade Turns for Grouped Combatants** (world setting, default **off** — a newer, more structural change to the combat flow than the module's other automations, worth trying out before leaving on)
- **Ring-Highlight Grouped Combatants' Turn** (world setting, default **off** — writes a real, synced change to token ring colors, so it's opt-in like the setting above)
- **Auto-Roll NPC Initiative** (world setting, default **off** — rolls initiative for GM-controlled combatants the moment they're added to combat, with no dialog)

### Token HUD Automation

- **Apply Elevation to All Selected Tokens** (per-user setting, default **off**)
- **Apply Status Effects to All Selected Tokens** (per-user setting, default **off**)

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
| dnd5e system | 6.0.0+ |

Versions before dnd5e 6.0 aren't supported — 6.0 moved chat-message linkage (targets, activity/item references, the originating-message link) off flags onto dedicated system data models, which this module reads directly.

## Credits

The automatic damage roll feature is adapted from [Auto Damage Rolls](https://gitlab.com/injustfr/dnd-auto-damage-rolls) by Injust, used under the MIT license.

## License

MIT — see [LICENSE](LICENSE).
