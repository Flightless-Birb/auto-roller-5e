import { MODULE_ID } from "../constants.mjs";
import { isFeatureEnabled } from "../settings.mjs";

const MOVE_THROTTLE_MS = 20;

// Closest point on a token's axis-aligned bounding rectangle to the ray from its
// center toward (targetX, targetY) — i.e. where that ray exits the token's footprint.
function getTokenBorderPoint(token, targetX, targetY) {
  const bounds = token.bounds;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (!dx && !dy) return { x: cx, y: cy };

  const scale = Math.min(
    dx ? (bounds.width / 2) / Math.abs(dx) : Infinity,
    dy ? (bounds.height / 2) / Math.abs(dy) : Infinity
  );
  return { x: cx + dx * scale, y: cy + dy * scale };
}

// dnd5e.preCreateActivityTemplate fires once per placed template, before interactive
// placement begins (AbilityTemplate.fromActivity, before drawPreview()/mouse handling
// starts) — flagging here is what the movement wrapper below reads per-template. A
// self-range cone/ray only ever makes sense originating from the caster, so leaving it
// as a freely-draggable origin (dnd5e's default) is a manual correction every time.
//
// Unlike the rest of this module, this isn't gated to GM-performed actions: it's a
// placement-preview convenience with no downside for anyone, so it's controlled purely
// by each user's own user-scoped setting (checked here, on whoever is placing the
// template) rather than by who's using it.
Hooks.on("dnd5e.preCreateActivityTemplate", (activity, templateData) => {
  if (!isFeatureEnabled("anchorSelfRangeTemplates")) return;
  if (!["cone", "ray"].includes(templateData.t)) return;
  if (activity.range?.units !== "self") return;

  const token = activity.actor?.token?.object ?? activity.actor?.getActiveTokens()[0];
  if (!token) return;

  foundry.utils.setProperty(templateData, `flags.${MODULE_ID}.anchorToToken`, true);
  foundry.utils.setProperty(templateData, `flags.${MODULE_ID}.sourceTokenUuid`, token.document.uuid);
});

let lastMoveTime = 0;

// Wraps AbilityTemplate#_onMovePlacement, the mousemove handler dnd5e binds fresh per
// placement in activatePreviewListeners (`this._onMovePlacement.bind(this)`, read at
// preview-start time), so patching the prototype method here takes effect for every
// future placement without needing to re-register anything. For flagged templates this
// replaces free-drag placement with "follow the mouse's direction from the token's own
// border" instead — same idea as midi-qol's equivalent for this dnd5e version, minus
// the range-clamping behavior this module doesn't implement.
function anchoredMovePlacement(wrapped, event) {
  const anchorToToken = this.document.flags?.[MODULE_ID]?.anchorToToken;
  if (!anchorToToken) return wrapped(event);

  const sourceTokenUuid = this.document.flags?.[MODULE_ID]?.sourceTokenUuid;
  const token = sourceTokenUuid ? fromUuidSync(sourceTokenUuid)?.object : null;
  if (!token) return wrapped(event);

  event.stopPropagation();
  const now = Date.now();
  if (now - lastMoveTime <= MOVE_THROTTLE_MS) return;
  lastMoveTime = now;

  const mouse = event.data.getLocalPosition(this.layer);
  const border = getTokenBorderPoint(token, mouse.x, mouse.y);
  const direction = Math.toDegrees(Math.atan2(mouse.y - border.y, mouse.x - border.x));
  const snapped = this.getSnappedPosition({ x: border.x, y: border.y });

  this.document.updateSource({ x: snapped.x, y: snapped.y, direction });
  this.refresh();
}

// This targets AbilityTemplate, dnd5e's pre-6.0.0 placement flow — the in-development
// 6.0.x branch replaces it with a Region-based TemplatePlacement system entirely, so
// wrapping this same method there would either register against a class that no longer
// exists (a hard error) or silently do nothing if a deprecated shim of it lingers but
// isn't actually in the active placement path anymore. Neither is worth risking, so
// this only ever attempts registration below dnd5e 6.0.0.
const MAX_COMPATIBLE_DND5E_VERSION = "6.0.0";

// Registration only depends on version/libWrapper availability, not on the setting's
// current value — Hooks.once("init") fires exactly once, at world load, so gating
// registration on a live setting check here would mean toggling the setting later in
// the same session could never take effect without a full reload. The setting itself
// is still checked dynamically, every time a template is placed, in the
// dnd5e.preCreateActivityTemplate handler above — that's what actually turns the
// behavior on/off, immediately, without needing this to re-run.
Hooks.once("init", () => {
  if (!foundry.utils.isNewerVersion(MAX_COMPATIBLE_DND5E_VERSION, game.system.version)) {
    console.warn(
      `${MODULE_ID} | Anchor Self-Range Cone/Ray Templates targets dnd5e's pre-6.0.0 AbilityTemplate `
      + `placement flow and is not available on dnd5e ${game.system.version}.`
    );
    return;
  }

  if (typeof libWrapper === "undefined") {
    console.error(`${MODULE_ID} | lib-wrapper is required for self-range template anchoring but is not active.`);
    return;
  }

  libWrapper.register(MODULE_ID, "dnd5e.canvas.AbilityTemplate.prototype._onMovePlacement", anchoredMovePlacement, "MIXED");
});
