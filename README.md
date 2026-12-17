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
- **Area-of-effect activities** — dnd5e doesn't auto-target tokens under a placed area shape, so this checks which tokens actually fall inside the placed shape and rolls saves for the GM-controlled ones among them. This works whichever scene the GM is viewing. On a scene using Foundry v14 Scene Levels, only tokens on the level the area was placed on are included, so a spell on one floor of a multi-story building doesn't catch tokens directly above or below. For a Self-range area (a cone, line, or emanation from the caster) the caster isn't included, and an activity that affects only allies or only enemies includes only tokens with the same (or a different) disposition as the caster.
- Defeated creatures aren't rolled for, and no creature rolls twice for the same card — e.g. when the card's Place Template button is used again to correct a misplaced area.
- If an activity allows a choice of ability (e.g. "Dexterity or Constitution"), the target's better save is used, matching the "your choice" wording of the rule.

Area placement is read from dnd5e's `Region`-based backend (`TemplatePlacement`, matching Foundry v14's Scene Regions framework, which absorbed the old `MeasuredTemplate` document type entirely).

For area-of-effect activities, every affected token — not just the GM-controlled ones this module rolls saves for — is set as targeted using Foundry's normal targeting reticle, the same as if the caster had targeted them by hand, and both the damage card's "Apply" section and the activity card's "Effects" section are corrected to match. The reticle alone isn't enough: the auto-damage-rolls feature above can roll damage before the area is even placed (they're triggered independently), so the damage message frequently already exists with an empty target list baked in by the time this feature knows who's actually in the blast. When that happens, this feature updates that message's targets directly instead; the activity's own usage card (which the "Effects" section reads from) is always created before area placement finishes, so it's updated directly every time.

**Why GM-controlled, not GM-performed:** unlike the damage-roll hooks above, saving throws are triggered by document sync events that fire identically on every connected client, regardless of who used the activity — a player casting a spell at the GM's monsters is the common case. So this feature gates on whether the *target* has an active non-GM owner, not on who performed the roll, and only the table's single active GM account acts (to avoid duplicate rolls if more than one GM-level account is connected).

Saves wait for damage before rolling only in the one case where that's fast and predictable: the caster is GM-controlled and the GM's own damage auto-roll (above) is enabled, which rolls with no dialog and no human interaction. In every other case — a player's own auto-rolled damage (their roll dialog still appears, so there's no telling how long that takes) or a plain manual "Roll Damage" click from anyone at any point — saves roll immediately instead of guessing at a wait.

Each auto-rolled save is stamped with the same `system.origin` link back to its usage message that a manually-clicked save gets, which is what lets dnd5e's own damage card correctly recognize and account for it: dnd5e 6.0 natively pre-selects each target's Apply Damage multiplier once their save result is known, based on the activity's "Damage on Save" setting (no damage / half damage — full needs no change, since that's the card's default anyway). This module doesn't do anything extra for that anymore — it's dnd5e's own behavior now, and it works the same for both this module's auto-rolled saves and anyone's manual ones.

### Link Manually Rolled Saves to Activity Cards (on by default)

A save rolled from the activity card's own Save button is attached to that card, so it shows in the card's results and sets the damage card's half/no-damage multiplier. A save rolled any other way, most often from the character sheet, isn't, and the GM has to sort it out by hand. When enabled, this attaches such a save to the card it belongs to, the same way the card's button would have, including the DC (without it dnd5e can't tell success from failure).

A save is only attached when all of these hold:

- it's an ordinary ability save (not concentration or death) that isn't already attached to a card;
- a save activity's card was posted within the previous **2 minutes**, allowing that save's ability;
- the creature that rolled is one of that card's recorded targets, and that target has **no save attached to the card yet** (a re-roll or a second roll is left alone);
- the roll doesn't already carry a different DC.

If several cards qualify, the most recent wins. If an area spell's targets aren't known yet when the save is rolled (the area hasn't finished being placed), it's retried once the card's targets are filled in.

There's no separate wait for damage: the damage card's multiplier is computed from the card's attached saves whenever it renders, so a damage card rolled before or after the saves picks them up either way.

### Automatic Concentration Checks (GM-controlled targets only)

When a GM-controlled NPC or monster that's concentrating on an effect takes damage, dnd5e prompts a concentration check but still requires someone to click it. When enabled, this feature rolls that check automatically the moment the prompt appears, the same way the saving-throw feature above rolls target saves — leaving player characters' own concentration checks untouched, since those should stay in the player's hands.

Like the saving-throw feature, this reacts to a chat message that's synced to every client rather than to who caused the damage, so it gates on the concentrating actor's ownership (no connected non-GM owner) rather than on who dealt the damage, and only the table's single active GM account acts to avoid duplicate rolls.

### Auto-Target Self for Self-Range Activities (on by default)

An activity with a range of Self and no area template (Shield, Rage, Absorb Elements, and similar) can only ever logically affect its caster, but dnd5e still records whatever the caster actually had targeted or selected at the moment they used it — often nothing, or leftover targets from a previous action — leaving the GM to manually retarget before applying its effects or damage. When enabled, this forces that activity's chat card to record just the token that used it, ignoring whatever else was or wasn't targeted.

Unlike this module's roll automations, this isn't restricted to GM-controlled casters — a player forgetting to target themselves for a self-buff is the common case this fixes — since it only corrects what's shown on the GM's own client (the one that will apply the activity's effects/damage either way), not who's allowed to act. Activities whose target is something other than the caster (allies, enemies, a number of creatures) keep whatever was actually targeted, and self-range activities that *do* have an area template (Burning Hands, Thunderwave, and other cone/sphere-from-self spells) are untouched — those still need their real, placed-area targets, which the saving-throw automation above already handles.

### Skip Roll Configuration Prompts (optional)

Attack rolls and saving throws normally show a dialog for picking advantage/normal/disadvantage and adding a situational bonus before the roll happens. When enabled, this setting skips that dialog for GM-performed attack rolls and for this module's auto-rolled saving throws, rolling with default values instead — removing another manual step from the GM's turn. Player-triggered rolls are never affected.

This is separate from the two features above and can be toggled independently — for example, keep auto-rolling damage and saves, but still see the prompt so you can apply situational advantage/disadvantage by hand.

Hold **Shift** when clicking an attack to get the prompt anyway for that one roll. (This reverses dnd5e's usual meaning of Shift-click, which is "skip the prompt" — with the prompt already skipped, Shift brings it back.)

### Skip Ability/Skill/Save Configuration Prompts (optional)

The same as above, for the GM's ability checks, skill checks, tool checks, and saving throws (including concentration saves, and initiative rolled with its dialog, since dnd5e treats that as an ability check). It also skips the "Ability Check or Saving Throw?" prompt that some ways of rolling an ability show (macros, hotbar entries, and some other modules — dnd5e's own sheets have separate check and save buttons), going straight to the saving throw. Hold **Shift** when clicking to get the standard prompt instead. Player-triggered rolls are never affected.

### Skip Activity Configuration Prompts (optional)

Using an activity normally shows a dialog for spell scaling/upcast level, beginning concentration, resource consumption, and area-template creation — one dialog covering all of them. When enabled, this setting skips it for GM-performed activity use, proceeding with default values (base level, standard consumption, concentration begun automatically if required) instead of stopping to ask. Interactive area-template placement itself isn't affected — that's a separate step that still happens normally, so the area-of-effect save automation above keeps working. Player-triggered activity use is never affected.

### Anchor Self-Range Cone/Ray Templates (optional, requires [lib-wrapper](https://foundryvtt.com/packages/lib-wrapper))

A cone or ray/line template for an activity with range Self only ever makes sense originating from the caster, but dnd5e still places it as a freely-draggable shape by default — requiring a manual correction every time. When enabled, this anchors the template to the placing user's own token border and has it follow the token as the mouse moves, instead.

Unlike every other feature in this module, this one isn't GM-gated and isn't a world setting — it's a per-user setting (Foundry's "user" scope, distinct from "client": scoped to the user's account within this world, not shared with whoever else happens to use the same browser), since it only affects templates that user personally places and has no downside for anyone, GM or player. It's also unlike every other feature in another way: it works by patching a placement method rather than only reacting to hooks, since there's no hook that fires during mouse movement otherwise. That's why it's off by default: it's a more invasive kind of change than the rest of this module, worth enabling once you've confirmed it behaves well alongside your other modules.

This targets core Foundry's own `RegionLayer#placeRegions` — the shared placement tool behind dnd5e's `TemplatePlacement` API (and any other Region placement, by any module or system) — supplying a custom mouse-move handler only while a self-range cone/ray from an activity with this setting enabled is actively being placed, so it never affects unrelated Region placements. This intentionally patches a *core Foundry* method rather than a dnd5e one: dnd5e's own placement class for this (`AbilityTemplate`) is no longer called by anything in normal play as of dnd5e 6.0, replaced entirely by the Region-based flow this now targets instead.

### Cascade Turns for Grouped Combatants (optional)

The combat tracker already visually groups combatants that share an unlinked token's source actor — e.g. five identical goblins dropped onto the scene. When enabled, every member of that group except the last is automatically skipped straight through, landing on a normal, un-skipped turn only for the group's final member — instead of requiring a manual click through each identical, uninteresting turn. Only the last member's turn gets a real pause because recharge rolls, legendary actions, and other start-of-turn effects need one to actually be seen and used, not just to fire and vanish in a rapid, back-to-back chain.

This extends dnd5e's own grouping concept rather than inventing a separate one — it reuses the exact same "same source actor" definition the tracker's own visual grouping already uses. Since group membership always shares one initiative slot, a group can never span a round boundary, and the skip is bounded by the group's own size, so a combat made up entirely of one group still reaches its last member and stops rather than cascading forever. Defeated members don't count as the group's last member, so the group's real turn always lands on a living combatant (defeated members after it are skipped too).

Going back mirrors this: from any member of a group, Previous Turn goes back past the whole group to the combatant before it, rather than stepping onto members that were skipped on the way forward. Hold **Shift** while clicking Previous Turn to step back one combatant at a time instead (e.g. to revisit a skipped member).

### Turn Marker on Grouped Combatants (on by default)

While it's a grouped combatant's turn, shows core Foundry's combat turn marker on every token in that group that isn't defeated (marked defeated in the tracker, or dead) — the same grouping the combat tracker uses — instead of only the one whose turn it technically is. It respects the turn marker settings (disabled globally or per token means no marker), and it's purely a display change on each client: nothing is written to the tokens, so there's nothing to clean up.

### Keep Grouped Initiative in Sync (on by default)

When one combatant in an initiative group has its initiative changed — edited in the tracker, or re-rolled — every other member of that group is given the same value, so the group stays together. First rolls are left alone (dnd5e's own group initiative roll already handles those); only changes to an existing value are synced.

### Auto-Roll NPC Initiative (optional)

Rolls initiative automatically for GM-controlled NPCs and monsters the moment they're added to combat, instead of requiring a manual roll (or a click on the tracker's "Roll NPCs" button) for every group added. Player characters are never affected — they always roll their own initiative as normal.

Like the GM's own auto-rolled damage, this skips the roll straight past any configuration dialog — consistent with every other GM-side auto-roll in this module. Combatants added together are rolled together in one call to the encounter they were added to, so dnd5e's group initiative setting applies: a group of identical monsters shares one initiative and stays grouped in the tracker (which the turn cascade and group turn markers rely on). A combatant that already has an initiative value by the time this fires (e.g. dnd5e's own initiative-group assignment for a combatant joining an existing group) is left alone rather than re-rolled.

### Token HUD Automation

Two independent, per-user opt-ins that make an edit made via one token's HUD (the popup toolbar that appears when you select a token) apply to every currently-selected token at once, instead of just the one the HUD happens to be bound to. Both default **off**, since they change a long-standing piece of core Foundry behavior — worth confirming they behave the way you expect before leaving them on.

- **Apply Elevation to All Selected Tokens** — entering an elevation value in the HUD applies the same edit to every other selected token too. A relative entry (e.g. `+5`/`-5`) is applied relative to each token's *own* current elevation, not forced to one identical absolute value — so a mixed-elevation group all shifts up or down together rather than being flattened to match whichever token you happened to click.
- **Apply Status Effects to All Selected Tokens** — clicking (or right-clicking, for the overlay icon) a status effect in the HUD applies that same toggle to every other selected token's actor too, in addition to the one the HUD is bound to.

Neither feature changes what happens with only one token selected, and both work purely on top of the existing HUD — no new dialogs or extra steps for the common single-token case.

### Character Sheet Enhancement

- **Spell Browser Button** — adds a "Browse Spells" button to the bottom of the character sheet's Spells tab. It opens dnd5e's compendium browser on the Spells tab, pre-filtered to the spell lists for each of the character's classes and subclasses (matched by identifier, then by name), and to spell levels 0 through the character's highest available spell slot (any slot type, including pact slots). The filters are only a starting point, not locked — they can be changed in the browser as normal.
- **Equipment Browser Button** — adds a "Browse Equipment" button to the bottom of the character sheet's Inventory tab. It opens the compendium browser on the Items tab, filtered to the source "Player's Handbook (2024)" when the official 2024 Player's Handbook module is active. Without it, the button filters to the system's own SRD items instead (SRD 5.2 or SRD 5.1, following the world's rules version), with magical items excluded — so the Player's Handbook is never required. As with spells, the filters can be changed in the browser.

### Create Effect from Chat Cards (GM)

Inspired by the pf2e module [Extempore Effects](https://github.com/shemetz/pf2e-extempore-effects). Right-click any chat card tied to an item (usage, attack, damage, or save card) and choose **Create Effect** to turn it into an effect on your selected tokens — handy for homebrew or imported features that don't come with effects of their own (official content usually does, and dnd5e's Effects tray on the card still applies those).

The effect takes the item's name, image, and description. Its conditions and duration are worked out for you, then shown in a review dialog to adjust before applying (Shift-click **Create Effect** to skip the dialog):

- **Conditions** — dnd5e's conditions mentioned in the description as something the target gets ("has the Frightened condition", "is knocked Prone"). Wording that means the opposite is skipped ("can't be Charmed", "immune to the Poisoned condition", "ending the Grappled condition"). Conditions that include others, like Paralyzed and Incapacitated, are carried along.
- **Duration** — the activity's or spell's own duration if it has one; otherwise wording like "until the start of your next turn" or "until the end of its next turn" (dnd5e's start/end-of-turn expiry for the source or the target), or "for 1 minute".

It's best-effort by design — it reads wording, not rules — so other text (e.g. "can't take reactions") stays in the description rather than becoming automation, and repeat saves are left to you.

### Send Items & Currency (on by default)

Inspired by the [Give Item](https://github.com/simonvdv/FoundryVTT-giveitem) module, but with no confirmation needed from the recipient.

- **Items** — right-click an item on any sheet (character, NPC, vehicle, group) and choose **Send Item**, then pick the recipient and, for a stack, how many (defaults to the whole stack). Any player-owned actor can receive, of any type. The item moves the way dnd5e's own drag-and-drop between actors does: a container takes its contents with it, attunement, equipped, and prepared status are cleared on the copy, NPC gear (items with dnd5e's *gear* property) arrives as the standard player version, and a consumable joins an identical stack the recipient already has.
- **Currency** — other players' actors appear as destinations in the **Transfer** tab of dnd5e's own Currency Manager (the coin button on the sheet).
- **GM record** — every transfer posts a chat card whispered to the GMs, saying who sent what, from which actor, to which.

Sending to an actor you don't own is carried out by the active GM's client, which first checks you really own what's being sent — so a GM needs to be online for that. Sending between actors you own works without one.

**Can't be sent:** anything that isn't a physical item (spells, features, classes, subclasses, backgrounds, species, bastion facilities, renown); natural weapons, which include Unarmed Strike and monster attacks like Bite or Claw; natural armor; vehicle equipment; items that only exist because of something else (e.g. conjured by a spell); and NPC weapons that aren't marked as gear, which are monster attacks with monster stats.

### Player List Options (GM)

Two extra entries on the right-click menu for a player in the players list (bottom left), next to core's own "Pull to Scene":

- **Request Roll** — opens a small dialog, like Monk's TokenBar's request dialog but for that one player's character (their assigned character, or the only player character they own — you're told if there's neither): a DC (optionally shown on the card), a roll mode, and a grid of ability checks, saving throws, and skill checks. Clicking one posts dnd5e's own request card, which the player rolls from with their usual roll dialog; the card records the result and marks it as a success or failure against the DC, following dnd5e's Challenge Visibility setting. Anything other than a public roll is only shown to that player and the GMs. Hiding the DC only leaves it off the card's text — it's still stored with the request, as dnd5e needs it to judge the result.
- **Pull to Level** — moves just that player to the scene and level you're viewing, the single-player version of a level's "Pull Everyone" in the scene navigation. Offered for any online player, like "Pull to Scene".

## Settings

Rather than a single flat settings list, the module's entry in Foundry's Configure Settings adds one button per bucket, each opening a small dialog with just that bucket's toggles:

### GM Combat Automation

- **Auto-Roll Damage** (world setting, default **on**)
- **Only Auto-Roll GM Damage on a Hit** (world setting, default **on** — turn off to have the GM's auto-rolled damage trigger even on a miss)
- **Auto-Roll Saving Throws** (world setting, default **on**)
- **Link Manually Rolled Saves to Activity Cards** (world setting, default **on**)
- **Auto-Roll Concentration Checks** (world setting, default **on**)
- **Auto-Target Self for Self-Range Activities** (world setting, default **on**)
- **Create Effect from Chat Cards** (world setting, default **on**)
- **Skip Roll Configuration Prompts** (world setting, default **off** — it removes the chance to apply situational advantage/disadvantage per roll, so it's opt-in)
- **Skip Ability/Skill/Save Configuration Prompts** (world setting, default **off** — same reasoning as the setting above)
- **Skip Activity Configuration Prompts** (world setting, default **off** — it removes the chance to choose things like upcasting a spell or opting out of resource consumption, so it's opt-in)

### Player Combat Automation

- **Auto-Roll My Damage** (per-user setting, default **off** — each player enables it for their own rolls; the usual roll dialog is never skipped, so nothing about their control over the roll changes)
- **Only Auto-Roll Player Damage on a Hit** (world setting, default **on** — turn off to have players' auto-rolled damage trigger even on a miss)
- **Anchor Self-Range Cone/Ray Templates** (per-user setting, default **off** — requires lib-wrapper and patches a dnd5e method rather than only reacting to hooks, so it's opt-in; each player and the GM enable it for themselves)

### Combat Tracker Automation

- **Turn Marker on Grouped Combatants** (world setting, default **on**)
- **Keep Grouped Initiative in Sync** (world setting, default **on**)
- **Cascade Turns for Grouped Combatants** (world setting, default **off** — a newer, more structural change to the combat flow than the module's other automations, worth trying out before leaving on)
- **Auto-Roll NPC Initiative** (world setting, default **off** — rolls initiative for GM-controlled combatants the moment they're added to combat, with no dialog)

### Token HUD Automation

- **Apply Elevation to All Selected Tokens** (per-user setting, default **off**)
- **Apply Status Effects to All Selected Tokens** (per-user setting, default **off**)

### Player List

- **Request Roll** (world setting, default **on**)
- **Pull to Level** (world setting, default **on**)

### Character Sheet Enhancement

- **Spell Browser Button** (per-user setting, default **on**)
- **Equipment Browser Button** (per-user setting, default **on**)
- **Send Items & Currency** (world setting, default **on**)

## Installation

Requires the [lib-wrapper](https://foundryvtt.com/packages/lib-wrapper) module. It's used by the Anchor Self-Range Cone/Ray Templates, Skip Ability/Skill/Save Configuration Prompts, and Apply Elevation to All Selected Tokens features, and by the area-of-effect saving throw automation to tell which activity card an area was placed from.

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
