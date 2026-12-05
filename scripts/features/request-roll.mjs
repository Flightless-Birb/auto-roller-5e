import { MODULE_ID } from "../constants.mjs";

// Roll requests are posted as dnd5e's own "request" chat cards (RequestMessageData) — the
// card dnd5e uses for group saves and skill checks. It lists the requested actor with a
// roll button only its player (and the GM) can use, records the result on the card, and
// marks it as a success or failure against the DC (subject to dnd5e's Challenge
// Visibility setting).
//
// The card calls a handler from CONFIG.DND5E.requests when its button is clicked. dnd5e's
// own "save"/"skill" handlers don't pass a message mode through, and there's none for
// plain ability checks, so this registers its own three, which roll through the actor's
// normal methods (the player still gets their usual roll dialog).
const HANDLERS = {
  check: { key: `${MODULE_ID}.check`, method: "rollAbilityCheck" },
  save: { key: `${MODULE_ID}.save`, method: "rollSavingThrow" },
  skill: { key: `${MODULE_ID}.skill`, method: "rollSkill" },
};

function createRequestHandler(method) {
  return async (actor, request, config, { event } = {}) => {
    const { messageMode, ...rollConfig } = config ?? {};
    // The same link dnd5e's own handlers stamp, which is how the card finds the result.
    const data = {};
    foundry.utils.setProperty(data, "flags.dnd5e.requestResult", { actorUuid: actor.uuid, requestId: request.id });
    const message = { data };
    // dnd5e's BasicRoll.toMessage treats rollMode as a v14 message mode ("public", "gm", ...).
    if (messageMode) message.rollMode = messageMode;
    const [roll] = (await actor[method]({ ...rollConfig, event }, {}, message)) ?? [];
    return roll?.parent ?? null;
  };
}

Hooks.once("init", () => {
  for (const { key, method } of Object.values(HANDLERS)) {
    CONFIG.DND5E.requests[key] = createRequestHandler(method);
  }
});

const HANDLER_KEYS = new Set(Object.values(HANDLERS).map((h) => h.key));

// dnd5e's request card heads its actor list "Party Members", written for group requests.
// These requests are always for one player's character, so the heading is dropped from
// this module's cards (identified by their handler) each time one renders.
// dnd5e.renderChatMessage, not core's renderChatMessageHTML: ChatMessage5e#renderHTML
// only inserts the card's own markup after core's hook has already fired.
Hooks.on("dnd5e.renderChatMessage", (message, html) => {
  if ((message.type !== "request") || !HANDLER_KEYS.has(message.system?.handler)) return;
  html.querySelector(".targets > strong")?.remove();
});

// The actor a roll request for this user is made for: their assigned character, or else
// the only player character they own.
export function requestActorFor(user) {
  if (user?.character) return user.character;
  const owned = game.actors.filter((a) => (a.type === "character") && a.testUserPermission(user, "OWNER"));
  return owned.length === 1 ? owned[0] : null;
}

function abilityLabel(key) {
  return CONFIG.DND5E.abilities[key]?.label ?? key;
}

// Card flavor and button text, using dnd5e's own strings for each kind of roll.
function describeRequest(type, key) {
  switch (type) {
    case "check": {
      const ability = abilityLabel(key);
      return {
        title: game.i18n.format("DND5E.AbilityPromptTitle", { ability }),
        button: game.i18n.format("DND5E.AbilityPromptTitle", { ability }),
        icon: "fa-solid fa-dice-d20",
        data: { ability: key },
      };
    }
    case "save": {
      const ability = abilityLabel(key);
      return {
        title: game.i18n.format("DND5E.SavePromptTitle", { ability }),
        button: game.i18n.format("DND5E.SavingThrowRoll", { ability }),
        icon: "fa-solid fa-shield-heart",
        data: { ability: key },
      };
    }
    case "skill": {
      const skillConfig = CONFIG.DND5E.skills[key];
      const ability = skillConfig?.ability ?? "";
      const labels = { skill: skillConfig?.label ?? key, ability: abilityLabel(ability) };
      return {
        title: game.i18n.format("DND5E.SkillPromptTitle", labels),
        button: game.i18n.format("DND5E.SkillRoll", labels),
        icon: "fa-solid fa-dice-d20",
        data: { skill: key, ability },
      };
    }
  }
  return null;
}

async function sendRollRequest(user, actor, { type, key, dc, showDc, messageMode }) {
  const request = describeRequest(type, key);
  if (!request) return null;

  const data = { ...request.data };
  if (Number.isFinite(dc)) data.target = dc;
  if (messageMode) data.messageMode = messageMode;

  const flavor = (showDc && Number.isFinite(dc))
    ? `${request.title} (${game.i18n.localize("DND5E.AbbreviationDC")} ${dc})`
    : request.title;

  const messageData = {
    flavor,
    speaker: { alias: game.user.name },
    system: {
      button: { icon: request.icon, label: request.button },
      data,
      handler: HANDLERS[type].key,
      targets: [{ actor: actor.uuid, user: user.id }],
    },
    type: "request",
  };

  // A public request is posted for everyone; otherwise the card is only shown to the
  // requested player and the GMs (the chosen mode also applies to the roll itself).
  if (messageMode && (messageMode !== "public")) {
    messageData.whisper = [user.id, ...game.users.filter((u) => u.isGM).map((u) => u.id)];
  }

  return ChatMessage.implementation.create(messageData);
}

// Remembered for the session, so a run of requests doesn't need re-entering each time.
// A null roll mode follows the core chat roll mode, as dnd5e's own roll dialogs do.
const lastUsed = { dc: 10, showDc: false, messageMode: null };

// Built the way dnd5e builds its own dialogs (e.g. PartyRequestDialog): a Dialog5e — a
// native <dialog> with the dnd5e2 theme, the form as its content, and the actor as the
// window subtitle — whose settings are a fieldset of formFields generated from data
// fields, as in dnd5e's roll configuration dialog. Defined on first use because it
// extends a dnd5e class.
let RequestRollDialog;

function getRequestRollDialogClass() {
  if (RequestRollDialog) return RequestRollDialog;
  const { BooleanField, NumberField, StringField } = foundry.data.fields;

  RequestRollDialog = class extends dnd5e.applications.api.Dialog5e {
    constructor({ user, actor, ...options } = {}) {
      super(options);
      this.user = user;
      this.actor = actor;
    }

    static DEFAULT_OPTIONS = {
      classes: [`${MODULE_ID}-request-roll`],
      // Widens to fit the option grid, whose columns size to the longest label.
      position: { width: "auto" },
      actions: { request: this.#onRequest },
      window: { title: "AUTOROLLER5E.RequestRoll.Title" },
    };

    // Each roll option posts its request straight away, so there's no footer to submit.
    static PARTS = {
      content: { template: `modules/${MODULE_ID}/templates/request-roll.hbs` },
    };

    get subtitle() {
      return this.actor?.name ?? "";
    }

    async _prepareContentContext(context, options) {
      const abilities = Object.keys(CONFIG.DND5E.abilities).map((key) => ({ key, label: abilityLabel(key) }));
      const skills = Object.entries(CONFIG.DND5E.skills)
        .map(([key, config]) => ({ key, label: config.label ?? key }))
        .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));

      return Object.assign(context, {
        fields: [
          {
            field: new NumberField({ label: game.i18n.localize("AUTOROLLER5E.RequestRoll.DC"), min: 0, integer: true }),
            name: "dc",
            value: lastUsed.dc,
          },
          {
            field: new BooleanField({
              label: game.i18n.localize("AUTOROLLER5E.RequestRoll.ShowDC"),
              hint: game.i18n.localize("AUTOROLLER5E.RequestRoll.ShowDCHint"),
            }),
            name: "showDc",
            value: lastUsed.showDc,
          },
          // The same field, label, and choices as dnd5e's RollConfigurationDialog.
          {
            field: new StringField({ label: game.i18n.localize("DND5E.RollMode"), required: true, blank: false }),
            name: "messageMode",
            value: lastUsed.messageMode ?? CONFIG.Dice.BasicRoll.getMessageMode(),
            options: Object.entries(CONFIG.ChatMessage.modes)
              .filter(([key]) => key !== "ic")
              .map(([value, mode]) => ({ value, label: game.i18n.localize(mode.label) })),
          },
        ],
        groups: [
          { type: "check", label: "DND5E.ActionAbil", options: abilities },
          { type: "save", label: "DND5E.ActionSave", options: abilities },
          { type: "skill", label: "DND5E.Skills", options: skills },
        ],
      });
    }

    static async #onRequest(event, target) {
      const values = new foundry.applications.ux.FormDataExtended(this.form ?? this.element).object;
      const dc = Number.isNumeric(values.dc) ? Number(values.dc) : null;
      Object.assign(lastUsed, { dc: dc ?? lastUsed.dc, showDc: !!values.showDc, messageMode: values.messageMode });

      await sendRollRequest(this.user, this.actor, {
        type: target.dataset.type,
        key: target.dataset.key,
        dc,
        showDc: !!values.showDc,
        messageMode: values.messageMode,
      });
      await this.close();
    }
  };
  return RequestRollDialog;
}

export function openRequestRollDialog(user) {
  const actor = requestActorFor(user);
  if (!actor) {
    ui.notifications.warn(game.i18n.format("AUTOROLLER5E.RequestRoll.NoCharacter", { name: user.name }));
    return;
  }
  const DialogClass = getRequestRollDialogClass();
  new DialogClass({ user, actor }).render({ force: true });
}
