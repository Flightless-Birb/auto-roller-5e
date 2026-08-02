// Diagnostic macro for auto-roller-5e — NOT part of the module, paste-and-run only.
//
// Usage: create a new Foundry "Script" macro (as the GM), paste this whole file in,
// save it, and run it once. It registers logging hooks for every hook name that could
// plausibly fire when an area save activity is placed. Then, as the GM, cast/use an
// area-of-effect save activity (e.g. Fireball) and watch the console (F12) for lines
// prefixed "AR5E-DEBUG". Leave the macro's hooks registered for the rest of the session;
// re-running the macro is safe, it just adds another set of listeners.

const HOOK_NAMES = [
  "createRegion",
  "createRegionDocument",
  "preCreateRegion",
  "updateRegion",
  "createMeasuredTemplate",
  "dnd5e.createMeasuredTemplate",
  "dnd5e.postCreateMeasuredTemplate",
];

for (const hookName of HOOK_NAMES) {
  Hooks.on(hookName, (...args) => {
    console.log(`AR5E-DEBUG | hook fired: "${hookName}"`, args);
  });
}

Hooks.on("createRegion", (regionDoc) => {
  console.log("AR5E-DEBUG | createRegion details", {
    id: regionDoc.id,
    name: regionDoc.name,
    flags: foundry.utils.deepClone(regionDoc.flags ?? {}),
    shapes: foundry.utils.deepClone(regionDoc.shapes ?? []),
    bounds: regionDoc.bounds,
    elevation: foundry.utils.deepClone(regionDoc.elevation ?? {}),
    hasTestPointMethod: typeof regionDoc.testPoint,
    tokensProperty: regionDoc.tokens ? [...regionDoc.tokens].map((t) => t.name) : regionDoc.tokens,
  });

  console.log("AR5E-DEBUG | resolved activity uuid ->", {
    fromActivityFlag: regionDoc.flags?.dnd5e?.activity,
    fromOriginFlag: regionDoc.flags?.dnd5e?.origin,
  });

  for (const token of canvas.tokens.placeables) {
    const point = { x: token.center.x, y: token.center.y, elevation: token.document.elevation ?? 0 };
    let result;
    try {
      result = regionDoc.testPoint(point);
    } catch (err) {
      result = `ERROR: ${err.message}`;
    }
    console.log(`AR5E-DEBUG | token "${token.name}" @`, point, "-> testPoint:", result);
  }
});

console.log(
  "AR5E-DEBUG | diagnostic hooks registered for:",
  HOOK_NAMES.join(", "),
  "— now cast an area-of-effect save activity."
);
