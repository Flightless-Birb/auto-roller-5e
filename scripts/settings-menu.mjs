import { MODULE_ID } from "./constants.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;

// Mirrors dnd5e's own settings-submenu pattern (CombatSettingsConfig, dnd5e.mjs
// ~48806, extending its BaseSettingsConfig ~48487) — a single shared template rendering
// a list of checkboxes, with the current-value lookup and submit handler done directly
// against this module's own settings rather than dnd5e's internal createSettingField
// helper, since that's private to dnd5e's own settings-config class hierarchy.
class AutoRollerSettingsMenu extends HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["standard-form", "auto-roller-5e-settings-menu"],
    position: { width: 520, height: "auto" },
    form: {
      closeOnSubmit: true,
      handler: AutoRollerSettingsMenu.#onSubmit,
    },
  };

  static PARTS = {
    config: { template: `modules/${MODULE_ID}/templates/settings-menu.hbs` },
  };

  // Overridden per bucket by createSettingsMenu() below.
  static SETTING_KEYS = [];

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // Prefixes the checkboxes' element ids, so they can't collide with other ids in the
    // document (or with the same menu's ids in another open window).
    context.idPrefix = this.id;
    context.fields = this.constructor.SETTING_KEYS.filter((key) => {
      const config = game.settings.settings.get(`${MODULE_ID}.${key}`);
      // World-scope settings require GM permission to change (game.settings.set throws
      // for non-GM users), and core Foundry's own Configure Settings sheet never shows
      // them to players either — the Player Combat Automation menu mixes per-user
      // toggles with one world-scope GM toggle, so this keeps that one out of a
      // player's view instead of rendering a checkbox that silently fails to save.
      return config?.scope !== "world" || game.user.isGM;
    }).map((key) => {
      const config = game.settings.settings.get(`${MODULE_ID}.${key}`);
      return {
        key,
        name: config?.name ? game.i18n.localize(config.name) : key,
        hint: config?.hint ? game.i18n.localize(config.hint) : "",
        value: game.settings.get(MODULE_ID, key),
      };
    });
    return context;
  }

  static async #onSubmit(event, form, formData) {
    for (const [key, value] of Object.entries(formData.object)) {
      await game.settings.set(MODULE_ID, key, !!value).catch((err) => console.error(`${MODULE_ID} |`, err));
    }
  }
}

// Each menu button needs its own class (ApplicationV2's per-class static config, e.g.
// SETTING_KEYS/window title, can't be swapped per-instance), so this returns a fresh
// subclass per bucket rather than one shared class taking constructor options.
export function createSettingsMenu({ title, keys }) {
  return class extends AutoRollerSettingsMenu {
    static DEFAULT_OPTIONS = {
      window: { title },
    };

    static SETTING_KEYS = keys;
  };
}
