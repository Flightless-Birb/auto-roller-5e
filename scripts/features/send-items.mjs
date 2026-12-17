import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";
import { registerWrapper } from "../utils.mjs";

// Sending items and currency to other players' actors, with no confirmation needed from
// the recipient. Inspired by the Give Item module, but:
//
// - A transfer between actors the sender doesn't both own runs on the active GM's client
//   (a core User query), which checks the sender really owns what's being sent. So no
//   one else has to accept it, and the item is never duplicated or lost to a client that
//   isn't connected.
// - Items move the way dnd5e's own drag-and-drop does: contents travel with containers,
//   attunement/equipped/prepared are cleared, NPC gear becomes its player version, and
//   consumables stack with an identical one on the recipient.
// - Currency uses dnd5e's own Currency Manager (its Transfer tab gains other players'
//   actors as destinations) rather than a separate dialog.
// - Every transfer posts a chat card whispered to the GMs.

const SETTING_KEY = "enableSendItems";
const QUERY_SEND_ITEM = `${MODULE_ID}.sendItem`;
const QUERY_SEND_CURRENCY = `${MODULE_ID}.sendCurrency`;
const DIALOG_TEMPLATE = `modules/${MODULE_ID}/templates/dialog-sections.hbs`;

// --- What can be sent, and to whom --------------------------------------------------------

// Physical items only (weapons, equipment, consumables, tools, loot, containers), minus:
// - natural weapons, which include Unarmed Strike and monster attacks like Bite or Claw;
// - natural armor, and vehicle equipment (parts of a vehicle);
// - items that only exist because of something else (dnd5e's dependentOn flag, e.g. an
//   item conjured by a spell) or cached copies of spells;
// - NPC weapons without dnd5e's "gear" property, which are monster attacks with monster
//   stats; ones marked as gear are converted to the standard player version when sent.
export function canSendItem(item) {
  if (!item?.actor || item.pack || !item.system?.isPhysical) return false;
  if (item.getFlag("dnd5e", "dependentOn") || item.getFlag("dnd5e", "cachedFor")) return false;

  const subtype = item.system.type?.value;
  if (item.type === "weapon") {
    if (subtype === "natural") return false;
    if (item.system.identifier === "unarmed-strike") return false;
    if (item.actor.system.isNPC && !item.system.properties?.has("gear")) return false;
  }
  if ((item.type === "equipment") && ["natural", "vehicle"].includes(subtype)) return false;
  return true;
}

function isPlayerOwned(actor) {
  return game.users.some((user) => !user.isGM && actor.testUserPermission(user, "OWNER"));
}

// Every world actor a player owns, of any type (characters, NPCs, vehicles, groups),
// except the one sending.
function recipientsFor(sourceActor) {
  return game.actors
    .filter((actor) => (actor.id !== sourceActor?.id) && isPlayerOwned(actor))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

// A destination the given user may send to: a player-owned actor, or one they own.
function isValidDestination(actor, user) {
  return (actor instanceof Actor) && !actor.pack && (isPlayerOwned(actor) || actor.testUserPermission(user, "OWNER"));
}

// Whether the current user can carry out a transfer to this actor themselves, without
// going through the GM.
function canTransferLocally(destination) {
  return game.user.isGM || destination.isOwner;
}

function gmIds() {
  return game.users.filter((u) => u.isGM).map((u) => u.id);
}

async function queryActiveGM(name, data) {
  const gm = game.users.activeGM;
  if (!gm) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.NoGM"));
  return gm.query(name, data, { timeout: 30_000 });
}

// --- Moving an item -----------------------------------------------------------------------

// The same clean-up dnd5e applies to an item dropped onto a different actor.
function resetTransferredData(data) {
  if (!data.system) return;
  for (const key of ["attuned", "equipped", "prepared", "crew.value"]) foundry.utils.deleteProperty(data.system, key);
}

// Adds the sent quantity to an identical consumable the recipient already has (same
// source, same name, not in a container), as dnd5e's drag-and-drop does.
function findStack(recipient, data) {
  const sourceId = data._stats?.compendiumSource ?? data.flags?.core?.sourceId;
  if ((data.type !== "consumable") || !sourceId) return null;
  return recipient.sourcedItems?.get(sourceId, { legacy: false })
    ?.filter((i) => !i.system.container && (i.name === data.name))?.first() ?? null;
}

// Moves `quantity` of `item` to `recipient`. Runs with permission to change both actors
// (the GM, or a user who owns both). A container always moves whole, with its contents.
async function transferItem(item, recipient, quantity) {
  const total = item.system.quantity ?? 1;
  const isContainer = item.type === "container";
  const count = isContainer ? total : Math.clamp(Math.floor(quantity) || total, 1, total);
  const sendsAll = count >= total;

  const source = (item.actor?.system.isNPC && item.system.asGear) ? await item.system.asGear() : item;
  const toCreate = await dnd5e.documents.Item5e.createWithContents([source], {
    transformAll: (doc) => {
      const data = (doc instanceof foundry.abstract.Document) ? doc.toObject() : doc;
      resetTransferredData(data);
      return data;
    },
    transformFirst: (data) => {
      if (Number.isFinite(data.system?.quantity)) data.system.quantity = count;
      return data;
    },
  });
  if (!toCreate?.length) throw new Error(game.i18n.format("AUTOROLLER5E.SendItems.Failed", { name: item.name }));

  let received;
  const stack = (toCreate.length === 1) ? findStack(recipient, toCreate[0]) : null;
  if (stack) {
    await stack.update({ "system.quantity": stack.system.quantity + count });
    received = stack;
  } else {
    const created = await Item.implementation.createDocuments(toCreate, { parent: recipient, keepId: true });
    received = created.find((i) => !i.system.container) ?? created[0];
  }

  if (sendsAll) await item.delete({ deleteContents: true });
  else await item.update({ "system.quantity": total - count });

  return { received, count };
}

// --- Chat card for the GMs ----------------------------------------------------------------

function link(doc, name = doc?.name) {
  const label = Handlebars.escapeExpression(name ?? "");
  return doc?.uuid ? `@UUID[${doc.uuid}]{${label}}` : label;
}

async function postTransferCard({ user, source, recipient, lines }) {
  const content = `
    <div class="${MODULE_ID}-transfer-card">
      <p>${game.i18n.format("AUTOROLLER5E.SendItems.Card.Header", {
        user: Handlebars.escapeExpression(user.name), source: link(source), recipient: link(recipient),
      })}</p>
      <ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul>
    </div>`;
  return ChatMessage.implementation.create({
    content,
    speaker: ChatMessage.getSpeaker({ alias: game.i18n.localize("AUTOROLLER5E.SendItems.Card.Alias") }),
    whisper: gmIds(),
  });
}

// --- Sending an item ----------------------------------------------------------------------

// The checked, permission-holding half of a send: used directly when the current user may
// change both actors, and by the GM's query handler otherwise.
async function performSendItem({ itemUuid, recipientUuid, quantity }, user) {
  if (!isFeatureEnabled(SETTING_KEY)) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.Disabled"));
  const item = await fromUuid(itemUuid);
  const recipient = await fromUuid(recipientUuid);
  if (!(item instanceof Item) || !canSendItem(item)) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.CantSend"));
  if (!item.actor.testUserPermission(user, "OWNER")) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.NotOwner"));
  if (!isValidDestination(recipient, user) || (recipient === item.actor)) {
    throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.BadRecipient"));
  }

  const source = item.actor;
  const name = item.name;
  const { received, count } = await transferItem(item, recipient, quantity);
  await postTransferCard({
    user, source, recipient,
    lines: [game.i18n.format("AUTOROLLER5E.SendItems.Card.Item", { count, item: link(received, name) })],
  });
  return { count, name, recipient: recipient.name };
}

async function sendItem(item, recipient, quantity) {
  const data = { itemUuid: item.uuid, recipientUuid: recipient.uuid, quantity };
  const result = (canTransferLocally(recipient) && item.isOwner)
    ? await performSendItem(data, game.user)
    : await queryActiveGM(QUERY_SEND_ITEM, data);
  ui.notifications.info(game.i18n.format("AUTOROLLER5E.SendItems.Sent", result));
}

// Built like dnd5e's own dialogs (Dialog5e, fieldsets of formFields, a form footer).
// Defined on first use because it extends a dnd5e class.
let SendItemDialog;

function getDialogClass() {
  if (SendItemDialog) return SendItemDialog;
  const { NumberField, StringField } = foundry.data.fields;

  SendItemDialog = class extends dnd5e.applications.api.Dialog5e {
    constructor({ item, recipients, ...options } = {}) {
      super(foundry.utils.mergeObject({
        buttons: [{ type: "submit", icon: "fa-solid fa-hand-holding-hand", label: "AUTOROLLER5E.SendItems.Send", default: true }],
      }, options));
      this.item = item;
      this.recipients = recipients;
    }

    static DEFAULT_OPTIONS = {
      classes: [`${MODULE_ID}-send-item`],
      position: { width: 400 },
      form: { handler: this.#onSubmit, closeOnSubmit: true },
      window: { title: "AUTOROLLER5E.SendItems.Title" },
    };

    static PARTS = {
      ...super.PARTS,
      content: { template: DIALOG_TEMPLATE },
    };

    get subtitle() {
      return this.item?.name ?? "";
    }

    async _prepareContentContext(context, options) {
      const label = (key) => game.i18n.localize(key);
      const total = this.item.system.quantity ?? 1;
      const fields = [{
        field: new StringField({ label: label("AUTOROLLER5E.SendItems.Recipient"), required: true, blank: false }),
        name: "recipient",
        value: this.recipients[0]?.uuid,
        options: this.recipients.map((actor) => ({
          value: actor.uuid,
          label: actor.name,
          group: label(CONFIG.Actor.typeLabels[actor.type] ?? actor.type),
        })),
      }];
      // Containers always move whole, with their contents.
      if ((total > 1) && (this.item.type !== "container")) {
        fields.push({
          field: new NumberField({
            label: label("AUTOROLLER5E.SendItems.Quantity"),
            hint: game.i18n.format("AUTOROLLER5E.SendItems.QuantityHint", { total }),
            min: 1, max: total, integer: true, required: true,
          }),
          name: "quantity",
          value: total,
        });
      }
      context.sections = [{ legend: "AUTOROLLER5E.SendItems.Section", fields }];
      return context;
    }

    static async #onSubmit(event, form, formData) {
      const { recipient, quantity } = formData.object;
      const actor = this.recipients.find((a) => a.uuid === recipient);
      if (!actor) return;
      try {
        await sendItem(this.item, actor, Number(quantity) || this.item.system.quantity || 1);
      } catch (err) {
        ui.notifications.error(err.message);
      }
    }
  };
  return SendItemDialog;
}

function openSendItemDialog(item) {
  const recipients = recipientsFor(item.actor);
  if (!recipients.length) {
    ui.notifications.warn("AUTOROLLER5E.SendItems.NoRecipients", { localize: true });
    return;
  }
  const DialogClass = getDialogClass();
  new DialogClass({ item, recipients }).render({ force: true });
}

// dnd5e builds the item context menu for every sheet's inventory (characters, NPCs,
// vehicles, groups) and passes it through this hook.
Hooks.on("dnd5e.getItemContextOptions", (item, menuItems) => {
  menuItems.push({
    label: "AUTOROLLER5E.SendItems.MenuLabel",
    icon: "fa-solid fa-hand-holding-hand",
    group: "action",
    visible: () => isFeatureEnabled(SETTING_KEY) && item.isOwner && canSendItem(item),
    onClick: () => openSendItemDialog(item),
  });
});

// --- Sending currency (dnd5e's Currency Manager) ------------------------------------------

const CURRENCY_KEYS = () => Object.keys(CONFIG.DND5E.currencies);

function cleanAmounts(amounts) {
  return Object.fromEntries(CURRENCY_KEYS().map((key) => {
    const value = Number(amounts?.[key]);
    return [key, (Number.isFinite(value) && (value > 0)) ? value : 0];
  }));
}

function formatCurrency(currency) {
  return Object.entries(currency)
    .filter(([, amount]) => amount)
    .map(([key, amount]) => `${amount} ${CONFIG.DND5E.currencies[key]?.abbreviation ?? key}`)
    .join(", ");
}

async function performSendCurrency({ originUuid, destinationUuids, amounts }, user) {
  if (!isFeatureEnabled(SETTING_KEY)) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.Disabled"));
  const origin = await fromUuid(originUuid);
  const originActor = (origin instanceof Actor) ? origin : origin?.actor;
  if (!origin?.system?.currency || !originActor?.testUserPermission(user, "OWNER")) {
    throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.NotOwner"));
  }
  const destinations = (await Promise.all((destinationUuids ?? []).map((uuid) => fromUuid(uuid))))
    .filter((d) => d && (d !== origin));
  const valid = destinations.every((d) => {
    if (d instanceof Actor) return isValidDestination(d, user);
    // Containers on an actor the user owns, as dnd5e's own transfer offers.
    return (d instanceof Item) && d.actor?.testUserPermission(user, "OWNER");
  });
  if (!destinations.length || !valid) throw new Error(game.i18n.localize("AUTOROLLER5E.SendItems.BadRecipient"));

  const results = new Map();
  await dnd5e.applications.Award.awardCurrency(cleanAmounts(amounts), destinations, { origin, results });

  for (const destination of destinations) {
    const sent = formatCurrency(results.get(destination)?.currency ?? {});
    if (!sent) continue;
    await postTransferCard({
      user, source: originActor, recipient: destination.actor ?? destination,
      lines: [game.i18n.format("AUTOROLLER5E.SendItems.Card.Currency", { amount: sent })],
    });
  }
  return true;
}

// Adds every player-owned actor to the Transfer tab's destinations (dnd5e itself only
// offers actors you own, your containers, and the primary party).
function transferDestinations(wrapped) {
  const destinations = wrapped();
  if (!isFeatureEnabled(SETTING_KEY)) return destinations;
  const actor = (this.document instanceof Actor) ? this.document : this.document?.parent;
  for (const recipient of recipientsFor(actor)) {
    if (!destinations.includes(recipient)) destinations.push(recipient);
  }
  return destinations;
}

// Transfers to actors the user owns go through dnd5e as normal; any that include another
// player's actor are carried out by the GM.
async function transferCurrency(wrapped, origin, destinations, amounts) {
  if (!isFeatureEnabled(SETTING_KEY) || destinations.every((d) => canTransferLocally(d.actor ?? d))) {
    return wrapped(origin, destinations, amounts);
  }
  try {
    await queryActiveGM(QUERY_SEND_CURRENCY, {
      originUuid: origin.uuid,
      destinationUuids: destinations.map((d) => d.uuid),
      amounts: cleanAmounts(amounts),
    });
  } catch (err) {
    ui.notifications.error(err.message);
  }
}

// --- Registration -------------------------------------------------------------------------

Hooks.once("init", () => {
  CONFIG.queries[QUERY_SEND_ITEM] = (data, { user }) => performSendItem(data, user);
  CONFIG.queries[QUERY_SEND_CURRENCY] = (data, { user }) => performSendCurrency(data, user);
  registerWrapper("dnd5e.applications.CurrencyManager.prototype.transferDestinations", transferDestinations, "WRAPPER");
  registerWrapper("dnd5e.applications.CurrencyManager.transferCurrency", transferCurrency, "MIXED");
});
