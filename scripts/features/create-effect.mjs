import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";

// "Create Effect" on a chat card's right-click menu (GM only), in the spirit of the pf2e
// module Extempore Effects: builds an ActiveEffect from the card's item — its name, image,
// and description — guesses its conditions and duration, lets the GM review them in a
// dialog (Shift-click skips it), and applies it to the selected tokens.
//
// It's offered for any card tied to an item, whether or not the item has effects of its
// own; dnd5e's Effects tray on the card still covers those.

const DIALOG_TEMPLATE = `modules/${MODULE_ID}/templates/dialog-sections.hbs`;

// --- Reading the description -------------------------------------------------------------

// Plain text from an item description: inline links and enrichers are reduced to their
// visible label (or the referenced key, for &Reference[prone]), roll enrichers like
// [[/save dex 15]] are dropped, and block boundaries keep a space between them.
function descriptionText(html) {
  const flattened = (html ?? "")
    .replace(/@[A-Za-z]+\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/&Reference\[([^\]]*)\](?:\{([^}]*)\})?/gi, (_, config, label) => {
      return label ?? config.split(/\s+/)[0].replace(/^[a-z]+=/i, "");
    })
    .replace(/\[\[[^\]]*\]\](?:\{([^}]*)\})?/g, (_, label) => label ?? "")
    .replace(/@[A-Za-z]+\[[^\]]*\]/g, "")
    .replace(/<\/(?:p|li|div|h\d|tr|td)>|<br\s*\/?>/gi, "$& ");
  const doc = new DOMParser().parseFromString(flattened, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The conditions that can be put on an effect: dnd5e's condition list, minus exhaustion,
// which needs a level rather than a simple on/off status.
function conditionChoices() {
  return Object.entries(CONFIG.DND5E.conditionTypes)
    .filter(([key]) => key !== "exhaustion")
    .map(([key, config]) => ({
      value: key,
      label: game.i18n.localize(config.name ?? config.label ?? key),
      pseudo: !!config.pseudo,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
}

// Wording that, earlier in the same clause, means a mention isn't the creature gaining the
// condition: "can't be Charmed", "immune to the Frightened condition", "ending the
// Poisoned condition", "Advantage on saving throws against being Prone", etc.
const NEGATION = /\b(?:can't|cannot|can not|isn't|is not|aren't|are not|immune|immunity|end(?:s|ed|ing)?|remov(?:e|es|ed|ing)|avoid(?:s|ed|ing)?|no longer|instead of|against|suppress(?:es|ed)?|cure[sd]?)\b/i;

// The conditions a description gives its target. Only dnd5e's real conditions are matched
// (not its pseudo-conditions like Bleeding or Cursed, which are ordinary words too).
function detectConditions(text) {
  const found = [];
  for (const { value, label, pseudo } of conditionChoices()) {
    if (pseudo) continue;
    const words = [...new Set([label, value])].map(escapeRegExp).join("|");
    for (const match of text.matchAll(new RegExp(`\\b(?:${words})\\b`, "gi"))) {
      const clause = text.slice(Math.max(0, match.index - 120), match.index).split(/[.;!?]\s/).pop();
      if (NEGATION.test(clause)) continue;
      found.push(value);
      break;
    }
  }
  return found;
}

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, "twenty-four": 24,
};

// A duration from the description's wording, when the item has no structured one.
// "until the start/end of ... next turn" maps to dnd5e's start/end-of-turn expiry: "your"
// is the creature using the item (the source); "its"/"their"/"the target's" is the affected
// creature; any other possessive ("the dragon's") names the source.
function textDuration(text) {
  const turn = text.match(/until the (start|end) of (your|its|their|the target's|the creature's|that creature's|[a-z' -]+?'s) next turn/i);
  if (turn) {
    const whose = turn[2].toLowerCase();
    const target = ["its", "their", "the target's", "the creature's", "that creature's"].includes(whose);
    const edge = turn[1].toLowerCase() === "start" ? "Start" : "End";
    return { value: null, expiry: `${target ? "target" : "source"}${edge}` };
  }

  const words = Object.keys(NUMBER_WORDS).map(escapeRegExp).join("|");
  const timed = text.match(new RegExp(`\\bfor (?:up to )?(\\d+|${words}) (round|minute|hour|day)s?\\b`, "i"));
  if (timed) {
    const value = Number.isNumeric(timed[1]) ? Number(timed[1]) : NUMBER_WORDS[timed[1].toLowerCase()];
    return { value, units: `${timed[2].toLowerCase()}s` };
  }
  return null;
}

// The activity's or item's own duration, when it has one; dnd5e converts it to effect
// duration data itself (DurationField#getEffectData).
function structuredDuration(activity, item) {
  for (const duration of [activity?.duration, item?.system?.duration]) {
    const data = duration?.getEffectData?.();
    if (data && (Number.isFinite(data.value) || data.expiry)) return data;
  }
  return null;
}

// --- Building and applying the effect -----------------------------------------------------

function prepareFromMessage(message) {
  const item = message?.getAssociatedItem?.({ scaled: true });
  if (!item) return null;
  const activity = message.getAssociatedActivity?.({ scaled: true }) ?? null;
  const actor = message.getAssociatedActor?.() ?? item.actor ?? null;
  const description = item.system?.description?.value ?? "";
  const text = descriptionText(description);
  return {
    source: { item, activity, actor, message },
    name: item.name,
    img: item.img,
    description,
    statuses: detectConditions(text),
    duration: structuredDuration(activity, item) ?? textDuration(text) ?? {},
  };
}

function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, v]) => (v !== undefined) && (v !== null) && (v !== "")));
}

// Effect duration from the reviewed values. dnd5e clears the value itself for expiries
// that don't take one (its start/end-of-turn and rest expiries).
function effectDuration({ value, units, expiry }) {
  const duration = {};
  if (Number.isFinite(value) && units) Object.assign(duration, { value, units });
  if (expiry) duration.expiry = expiry;
  return duration;
}

function buildEffectData(prepared) {
  const { item, activity, actor, message } = prepared.source ?? {};

  // Conditions that include others (Paralyzed includes Incapacitated) carry them along,
  // as dnd5e's own condition effects do.
  const statuses = new Set(prepared.statuses);
  for (const status of prepared.statuses) {
    for (const implied of CONFIG.DND5E.conditionTypes[status]?.statuses ?? []) statuses.add(implied);
  }

  // The same origin data dnd5e's Effects tray records, so the effect shows where it came
  // from and dnd5e can find the source creature for start/end-of-turn expiry.
  const origin = compact({
    activity: activity?.uuid,
    actor: actor?.uuid,
    item: activity ? undefined : item?.uuid,
    message: message?.uuid,
  });

  return {
    type: "base",
    name: prepared.name || game.i18n.localize("AUTOROLLER5E.CreateEffect.DefaultName"),
    img: prepared.img || "icons/svg/aura.svg",
    description: prepared.description ?? "",
    statuses: [...statuses],
    duration: effectDuration(prepared.duration ?? {}),
    system: { origin },
    flags: {
      [MODULE_ID]: { created: true },
      dnd5e: compact({ spellLevel: message?.system?.level, scaling: message?.system?.scaling }),
    },
  };
}

// Selected tokens, one entry per actor: several tokens of one linked actor share a single
// actor, which only needs the effect once.
function selectedTokens() {
  const tokens = new Map();
  for (const token of canvas.tokens?.controlled ?? []) {
    if (token.actor && !tokens.has(token.actor.uuid)) {
      tokens.set(token.actor.uuid, { uuid: token.document.uuid, name: token.name, actor: token.actor });
    }
  }
  return [...tokens.values()];
}

async function applyEffect(prepared, tokens) {
  const data = buildEffectData(prepared);
  let applied = 0;
  for (const { actor } of tokens) {
    try {
      await ActiveEffect.implementation.create(foundry.utils.deepClone(data), { parent: actor });
      applied++;
    } catch (err) {
      console.error(`${MODULE_ID} | create-effect: couldn't apply effect to ${actor.name}:`, err);
    }
  }
  if (applied) {
    ui.notifications.info(game.i18n.format("AUTOROLLER5E.CreateEffect.Applied", { name: data.name, count: applied }));
  }
}

// --- Review dialog ------------------------------------------------------------------------

// Built like dnd5e's own dialogs (Dialog5e: the dnd5e2 theme, the item as the window
// subtitle, fieldsets of formFields generated from data fields, and a form footer).
// Defined on first use because it extends a dnd5e class.
let CreateEffectDialog;

function getDialogClass() {
  if (CreateEffectDialog) return CreateEffectDialog;
  const { FilePathField, NumberField, SetField, StringField } = foundry.data.fields;

  CreateEffectDialog = class extends dnd5e.applications.api.Dialog5e {
    constructor({ prepared, tokens, ...options } = {}) {
      super(foundry.utils.mergeObject({
        buttons: [{
          type: "submit",
          icon: "fa-solid fa-person-rays",
          label: "AUTOROLLER5E.CreateEffect.Apply",
          default: true,
        }],
      }, options));
      this.prepared = prepared;
      this.tokens = tokens;
    }

    static DEFAULT_OPTIONS = {
      classes: [`${MODULE_ID}-create-effect`],
      position: { width: 480 },
      form: { handler: this.#onSubmit, closeOnSubmit: true },
      window: { title: "AUTOROLLER5E.CreateEffect.Title" },
    };

    static PARTS = {
      ...super.PARTS,
      content: { template: DIALOG_TEMPLATE },
    };

    get subtitle() {
      return this.prepared?.source?.item?.name ?? "";
    }

    async _prepareContentContext(context, options) {
      const { name, img, statuses, duration } = this.prepared;
      const label = (key) => game.i18n.localize(key);
      const units = [["rounds", "round"], ["turns", "turn"], ["minutes", "minute"], ["hours", "hour"], ["days", "day"]]
        .map(([value, key]) => ({ value, label: label(CONFIG.DND5E.timeUnits[key]?.label ?? value) }));

      context.sections = [
        {
          legend: "AUTOROLLER5E.CreateEffect.Section.Effect",
          fields: [
            { field: new StringField({ label: label("AUTOROLLER5E.CreateEffect.Name"), required: true, blank: false }), name: "name", value: name },
            { field: new FilePathField({ label: label("AUTOROLLER5E.CreateEffect.Image"), categories: ["IMAGE"] }), name: "img", value: img },
          ],
        },
        {
          legend: "AUTOROLLER5E.CreateEffect.Section.Conditions",
          fields: [{
            field: new SetField(new StringField(), {
              label: label("AUTOROLLER5E.CreateEffect.Conditions"),
              hint: label("AUTOROLLER5E.CreateEffect.ConditionsHint"),
            }),
            name: "statuses",
            value: statuses,
            options: conditionChoices().map(({ value, label }) => ({ value, label })),
            type: "checkboxes",
            stacked: true,
          }],
        },
        {
          legend: "AUTOROLLER5E.CreateEffect.Section.Duration",
          fields: [
            {
              field: new NumberField({ label: label("AUTOROLLER5E.CreateEffect.DurationValue"), min: 0, integer: true }),
              name: "duration.value",
              value: duration.value,
            },
            {
              field: new StringField({ label: label("AUTOROLLER5E.CreateEffect.DurationUnits") }),
              name: "duration.units",
              value: duration.units ?? "",
              options: units,
              blank: "",
            },
            {
              field: new StringField({
                label: label("AUTOROLLER5E.CreateEffect.Expiry"),
                hint: label("AUTOROLLER5E.CreateEffect.ExpiryHint"),
              }),
              name: "duration.expiry",
              value: duration.expiry ?? "",
              options: ActiveEffect.implementation.expiryOptions,
              blank: "",
            },
          ],
        },
        {
          legend: "AUTOROLLER5E.CreateEffect.Section.Recipients",
          fields: [{
            field: new SetField(new StringField(), { label: label("AUTOROLLER5E.CreateEffect.Recipients") }),
            name: "recipients",
            value: this.tokens.map((t) => t.uuid),
            options: this.tokens.map((t) => ({ value: t.uuid, label: t.name })),
            type: "checkboxes",
            stacked: true,
          }],
        },
      ];
      return context;
    }

    static async #onSubmit(event, form, formData) {
      const data = foundry.utils.expandObject(formData.object);
      const recipients = new Set([data.recipients ?? []].flat());
      const tokens = this.tokens.filter((t) => recipients.has(t.uuid));
      if (!tokens.length) {
        ui.notifications.warn("AUTOROLLER5E.CreateEffect.NoRecipients", { localize: true });
        return;
      }
      const value = Number.isNumeric(data.duration?.value) ? Number(data.duration.value) : null;
      await applyEffect({
        ...this.prepared,
        name: data.name,
        img: data.img,
        statuses: [data.statuses ?? []].flat().filter(Boolean),
        duration: { value, units: data.duration?.units || null, expiry: data.duration?.expiry || null },
      }, tokens);
    }
  };
  return CreateEffectDialog;
}

// --- Entry point --------------------------------------------------------------------------

async function createEffectFromMessage(message, { skipDialog = false } = {}) {
  const prepared = prepareFromMessage(message);
  if (!prepared) return;

  const tokens = selectedTokens();
  if (!tokens.length) {
    ui.notifications.warn("AUTOROLLER5E.CreateEffect.NoTokens", { localize: true });
    return;
  }

  if (skipDialog) return applyEffect(prepared, tokens);
  const DialogClass = getDialogClass();
  new DialogClass({ prepared, tokens }).render({ force: true });
}

Hooks.on("getChatMessageContextOptions", (app, options) => {
  options.push({
    label: "AUTOROLLER5E.CreateEffect.MenuLabel",
    icon: "fa-solid fa-person-rays",
    visible: (li) => {
      if (!game.user.isGM || !isFeatureEnabled("enableCreateEffect")) return false;
      return !!game.messages.get(li.dataset.messageId)?.getAssociatedItem?.();
    },
    onClick: (event, li) => {
      createEffectFromMessage(game.messages.get(li.dataset.messageId), { skipDialog: !!event?.shiftKey })
        .catch((err) => console.error(`${MODULE_ID} | create-effect:`, err));
    },
  });
});
