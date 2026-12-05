import { isFeatureEnabled } from "../settings.mjs";
import { registerWrapper } from "../utils.mjs";

const MOVE_THROTTLE_MS = 20;
// dnd5e calls placeRegions immediately after preCreateMeasuredTemplate; an anchor older
// than this means that placement never started (e.g. a later hook cancelled it).
const PENDING_ANCHOR_TTL_MS = 1000;
const ANCHORABLE_SHAPE_TYPES = new Set(["cone", "ray", "line"]);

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

// dnd5e 6.0 replaced the old AbilityTemplate/MeasuredTemplate placement flow with
// TemplatePlacement, which places Regions via core Foundry's own
// RegionLayer#placeRegion(s) — confirmed directly in source
// (module/documents/activity/mixin.mjs calls TemplatePlacement.fromActivity, never
// AbilityTemplate, for every activity that places an area; AbilityTemplate itself still
// exists but nothing in normal play calls it anymore). dnd5e.preCreateActivityTemplate
// (fired only from the now-dead AbilityTemplate.fromActivity) was replaced by
// dnd5e.preCreateMeasuredTemplate, fired from TemplatePlacement.fromActivity before
// interactive placement begins, with a differently-shaped payload: config.shapes is an
// array of {type, size, width, height} — "type" being a Region shape type ("cone",
// "ray"/"line", "emanation", etc.), not a MeasuredTemplate "t" code.
//
// This sets a one-shot pending state read by the placeRegions wrapper below, the same
// role templateData flags played for the old _onMovePlacement wrapper — there's no
// equivalent "flag this specific placement" field on the Region-placement config itself
// to stash it on instead.
let pendingAnchor = null;

Hooks.on("dnd5e.preCreateMeasuredTemplate", (activity, config) => {
  pendingAnchor = null;
  if (!isFeatureEnabled("anchorSelfRangeTemplates")) return;
  if (!config.shapes?.some((s) => ANCHORABLE_SHAPE_TYPES.has(s.type))) return;
  if (activity.range?.units !== "self") return;

  const token = activity.actor?.token?.object ?? activity.actor?.getActiveTokens()[0];
  if (!token) return;

  pendingAnchor = { sourceTokenUuid: token.document.uuid, createdAt: Date.now() };
});

let lastMoveTime = 0;

// Wraps RegionLayer#placeRegions — the shared core method behind ALL interactive Region
// placement, used far beyond just dnd5e templates, which is exactly why this only ever
// touches its behavior when the pending-anchor flag set above is present, consuming
// (and clearing) it immediately so this can never leak into an unrelated placement.
//
// A custom onMove callback is core Foundry's own supported extension point for this
// (RegionLayer#placeRegion(s) options: onMove/onRotate/onChange/preConfirm/preSkip),
// confirmed in client/canvas/layers/regions.mjs's #movePlacement — returning `false`
// from onMove skips the default `shape.move(position, {snap})` positioning for that
// event, and the caller commits whatever state this leaves `shape` in via
// `document.updateSource({shapes: [...]})` and refreshes the preview regardless, so
// there's no need to touch the document or trigger a refresh manually the way the old
// _onMovePlacement wrapper had to. onRotate (mouse-wheel rotation, dnd5e's own default
// for cone/ray) is suppressed the same way while anchored, since mixing wheel-rotate
// with mouse-follow-rotate would just have each one immediately undo the other.
function anchoredPlaceRegions(wrapped, data, options = {}) {
  const anchor = pendingAnchor;
  pendingAnchor = null;
  if (!anchor || (Date.now() - anchor.createdAt > PENDING_ANCHOR_TTL_MS)) return wrapped(data, options);

  const token = fromUuidSync(anchor.sourceTokenUuid)?.object;
  if (!token) return wrapped(data, options);

  const onMove = (args) => {
    const now = Date.now();
    if (now - lastMoveTime <= MOVE_THROTTLE_MS) return false;
    lastMoveTime = now;

    const { shape, position, snap } = args;
    const border = getTokenBorderPoint(token, position.x, position.y);
    // 5e's own placement rule for a template's origin (corner, center, or edge midpoint
    // of a grid square) is exactly what ClientShapeData#_getSnappedPoint already
    // implements for the *default* (non-anchored) move() — CONST.GRID_SNAPPING_MODES
    // CENTER | VERTEX | EDGE_MIDPOINT at resolution 1 (confirmed in
    // client/data/shapes.mjs). Bypassing move() to anchor the origin to the token's
    // border also bypassed that snapping entirely; calling the same method ourselves on
    // the computed border point keeps the anchored origin honoring the same rule a
    // freely-placed template's origin would.
    const origin = snap ? shape._getSnappedPoint(border) : border;
    let rotation = Math.toDegrees(Math.atan2(position.y - origin.y, position.x - origin.x));
    rotation = snap ? shape._getSnappedRotation(rotation) : rotation.toNearest(0.01);

    shape.updateSource({ x: origin.x, y: origin.y, rotation });
    return false;
  };

  return wrapped(data, { ...options, onMove, onRotate: () => false });
}

Hooks.once("init", () => {
  registerWrapper("foundry.canvas.layers.RegionLayer.prototype.placeRegions", anchoredPlaceRegions, "MIXED");
});
