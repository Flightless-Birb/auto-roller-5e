import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";

// --- Elevation ---
//
// TokenHUD#_onSubmitElevation (core Foundry, client/applications/hud/token-hud.mjs) is a
// public instance method that reads only this.document, this.object, and
// event.target.value — nothing else on the HUD instance — confirmed directly from
// source. That makes it safe to re-invoke against a different token by swapping just
// those two properties via prototype delegation, rather than reimplementing its
// snapping/movement-action logic ourselves. It also re-parses event.target.value (via
// _parseAttributeInput, which supports both absolute and relative "+N"/"-N" input) on
// every call, so a relative entry is correctly re-applied against *each* token's own
// current elevation rather than forcing every token to one identical absolute value.
//
// this.document/this.object are getter-only accessors on BasePlaceableHUD (backed by a
// private #object field, with no setter) — Object.assign(Object.create(this), {...})
// throws ("setting getter-only property") because plain assignment still goes through
// the inherited accessor's (nonexistent) setter. Object.defineProperty instead defines
// new OWN data properties directly on the proxy, which shadow the inherited getters
// without ever invoking them.
async function wrapSubmitElevation(wrapped, event, form, formData) {
  const result = await wrapped(event, form, formData);
  if (!isFeatureEnabled("applyElevationToSelectedTokens")) return result;

  const others = canvas.tokens?.controlled.filter((t) => t.document !== this.document) ?? [];
  for (const token of others) {
    const proxy = Object.create(this);
    Object.defineProperty(proxy, "document", { value: token.document, configurable: true });
    Object.defineProperty(proxy, "object", { value: token, configurable: true });
    try {
      await foundry.applications.hud.TokenHUD.prototype._onSubmitElevation.call(proxy, event, form, formData);
    } catch (err) {
      console.error(`${MODULE_ID} | token-hud-multi-select: elevation propagation failed:`, err);
    }
  }
  return result;
}

Hooks.once("init", () => {
  if (typeof libWrapper === "undefined") {
    console.error(`${MODULE_ID} | lib-wrapper is required for Token HUD multi-select automation but is not active.`);
    return;
  }

  libWrapper.register(
    MODULE_ID,
    "foundry.applications.hud.TokenHUD.prototype._onSubmitElevation",
    wrapSubmitElevation,
    "WRAPPER"
  );
});

// --- Status effects ---
//
// TokenHUD's status-toggle handler (#onToggleEffect) is a private static class method —
// unreachable from outside the class body, so it can't be wrapped via libWrapper or any
// other external reference. Instead, this attaches an independent listener alongside the
// native one (both fire; neither calls stopPropagation), reading the same pre-toggle DOM
// state the native handler reads so every other selected token ends up in the same new
// state the clicked icon is switching to, rather than each toggling its own prior state.
//
// Markup confirmed in core's templates/hud/token-hud.hbs: effect icons are
// img.effect-control[data-action="effect"][data-status-id] inside .palette.status-effects.
// renderTokenHUD is a real hook — core Application fires "render" + each class name in
// its chain after every render.
async function propagateStatusEffect(hud, statusId, active, overlay) {
  for (const token of canvas.tokens?.controlled ?? []) {
    if (token.document === hud.document) continue; // native handler already owns the HUD's own token
    try {
      await token.actor?.toggleStatusEffect(statusId, { active, overlay });
    } catch (err) {
      console.error(`${MODULE_ID} | token-hud-multi-select: status effect propagation failed:`, err);
    }
  }
}

Hooks.on("renderTokenHUD", (hud, element) => {
  if (!isFeatureEnabled("applyStatusEffectsToSelectedTokens")) return;

  for (const icon of element.querySelectorAll(".effect-control[data-status-id]")) {
    const onEffectClick = (event) => {
      const statusId = icon.dataset.statusId;
      const active = !icon.classList.contains("active"); // pre-toggle DOM state, same as the native handler reads
      const overlay = event.button === 2;
      propagateStatusEffect(hud, statusId, active, overlay);
    };
    icon.addEventListener("click", onEffectClick);
    icon.addEventListener("contextmenu", onEffectClick);
  }
});
