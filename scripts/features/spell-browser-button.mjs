import { isFeatureEnabled } from "../settings.mjs";
import { addTabButton } from "../sheet-buttons.mjs";

// Spell list registry keys are "type:identifier" (e.g. "class:wizard"), matching the
// compendium browser's own "spelllist" filter choices. Matched by identifier first, then
// by display name, so a homebrew class whose identifier doesn't line up with its list's
// still finds it as long as the names agree.
function findSpellListKey(type, item) {
  const registry = dnd5e.registry.spellLists;
  const identifier = item?.system?.identifier;
  if (identifier && registry.forType(type, identifier)) return `${type}:${identifier}`;

  const name = item?.name?.toLowerCase();
  if (!name) return null;
  return registry.options.find((o) => o.type === type && o.label.toLowerCase() === name)?.value ?? null;
}

function spellListFilter(actor) {
  const selected = {};
  for (const cls of Object.values(actor.spellcastingClasses ?? {})) {
    const classKey = findSpellListKey("class", cls);
    if (classKey) selected[classKey] = 1;
    const subclassKey = findSpellListKey("subclass", cls.subclass);
    if (subclassKey) selected[subclassKey] = 1;
  }
  return selected;
}

// Every slot type (leveled, pact, and any others) is a system.spells entry with its own
// max and level, so this covers all casting methods without special-casing any.
function highestSlotLevel(actor) {
  let highest = 0;
  for (const slot of Object.values(actor.system?.spells ?? {})) {
    if ((slot?.max ?? 0) > 0 && (slot.level ?? 0) > highest) highest = slot.level;
  }
  return highest;
}

function openSpellBrowser(actor) {
  const additional = { level: { min: 0, max: highestSlotLevel(actor) } };
  const spelllist = spellListFilter(actor);
  if (!foundry.utils.isEmpty(spelllist)) additional.spelllist = spelllist;

  new dnd5e.applications.CompendiumBrowser({ tab: "spells", filters: { initial: { additional } } })
    .render({ force: true });
}

Hooks.on("renderCharacterActorSheet", (sheet, element) => {
  if (!isFeatureEnabled("enableSpellBrowserButton")) return;
  if (!sheet.isEditable) return;
  // Without a spellcasting class there's no list to filter to, and the browser would
  // open on every cantrip in every list.
  if (foundry.utils.isEmpty(sheet.actor?.spellcastingClasses ?? {})) return;

  addTabButton(element, {
    tab: "spells",
    id: "spell-browser",
    icon: "fa-solid fa-book-sparkles",
    label: "AUTOROLLER5E.SpellBrowserButton.Label",
    onClick: () => openSpellBrowser(sheet.actor),
  });
});
