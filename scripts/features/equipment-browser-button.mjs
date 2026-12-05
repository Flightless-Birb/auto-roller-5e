import { isFeatureEnabled } from "../settings.mjs";
import { addTabButton } from "../sheet-buttons.mjs";

const PHB_MODULE_ID = "dnd-players-handbook";
const PHB_BOOK = "PHB 2024";

// The system's own SRD item packs, by rules version: "equipment24" (modern) is flagged as
// SRD 5.2 and "items" (legacy) as SRD 5.1.
const SRD_BOOKS = { modern: "SRD 5.2", legacy: "SRD 5.1" };

// The compendium browser's source filter matches system.source.slug, which dnd5e derives
// from the book key with its own formatIdentifier (e.g. "PHB 2024" -> "phb-2024").
function sourceSlug(book) {
  return dnd5e.utils.formatIdentifier(book);
}

// With the 2024 Player's Handbook active, its books are the only source filter ticked —
// its Equipment pack holds no magic items, so nothing else is needed. Otherwise this falls
// back to the system's SRD items for the world's rules version, excluding magical ones, so
// the module never depends on the PHB being installed.
function equipmentFilters() {
  if (game.modules.get(PHB_MODULE_ID)?.active) {
    return { source: { [sourceSlug(PHB_BOOK)]: 1 } };
  }
  const book = SRD_BOOKS[game.settings.get("dnd5e", "rulesVersion")] ?? SRD_BOOKS.modern;
  return { source: { [sourceSlug(book)]: 1 }, properties: { mgc: -1 } };
}

// dnd5e's compendium browser only supports *locked* source filters up front, and locking
// one would also lock the type list and every other filter. An initial (unlocked) one is
// dropped: a set filter only applies keys among its choices, and the source filter's
// choices are only collected from the results after the first fetch — then
// _renderSourceFilters draws that filter from locked values alone, so it shows unticked.
//
// This waits for that point (the choices now exist) and then re-renders the filters and
// results, exactly as the browser does when a filter is clicked: the regular filters part
// shows the current source values ticked, and the refetch applies them. It reads the
// browser's current filter values rather than the button's originals, so it also keeps a
// source the user changed after a tab switch (which redraws the source filter again).
// Overridden on this one browser instance only, leaving every other browser untouched.
function keepSourceFilterApplied(browser) {
  const renderSourceFilters = browser._renderSourceFilters;
  browser._renderSourceFilters = async function (...args) {
    await renderSourceFilters.apply(this, args);
    const sources = this.currentFilters.additional?.source ?? {};
    const sourceFilter = this.element?.querySelector('[data-filter-id="source"]');
    const outOfSync = Object.entries(sources).some(([slug, value]) => {
      if (!value) return false;
      const state = sourceFilter?.querySelector(`filter-state[name="additional.source.${slug}"]`);
      return state && (Number(state.value) !== Number(value));
    });
    if (!outOfSync) return;
    const activeTab = this.constructor.TABS.find((t) => t.tab === this.tabGroups.primary);
    this.render({ parts: ["filters", "results"], dnd5e: { browser: { types: activeTab?.types } } });
  };
}

// "physical" is the compendium browser's basic-mode Items tab.
function openEquipmentBrowser() {
  const browser = new dnd5e.applications.CompendiumBrowser({
    tab: "physical",
    filters: { initial: { additional: equipmentFilters() } },
  });
  keepSourceFilterApplied(browser);
  browser.render({ force: true });
}

Hooks.on("renderCharacterActorSheet", (sheet, element) => {
  if (!isFeatureEnabled("enableEquipmentBrowserButton")) return;
  if (!sheet.isEditable) return;

  addTabButton(element, {
    tab: "inventory",
    id: "equipment-browser",
    icon: "fa-solid fa-shield-halved",
    label: "AUTOROLLER5E.EquipmentBrowserButton.Label",
    onClick: () => openEquipmentBrowser(),
  });
});
