// Diagnostic macro for auto-roller-5e — NOT part of the module, paste-and-run only.
//
// Usage: create a new Foundry "Script" macro (as the GM) and run it any time. Dumps the
// state everything in shouldHandle() depends on, plus which dnd5e version is active, so
// a "nothing happened" report can be narrowed to "gating logic skipped it" vs
// "gating passed but containment/rolling failed".

console.log("AR5E-DEBUG | game.user.isGM:", game.user.isGM);
console.log(
  "AR5E-DEBUG | activeGM:",
  game.users.activeGM?.name,
  game.users.activeGM?.id,
  "| this client's user id:",
  game.user.id,
  "| match:",
  game.user.id === game.users.activeGM?.id
);

try {
  console.log(
    "AR5E-DEBUG | enableAutoSaveRolls setting:",
    game.settings.get("auto-roller-5e", "enableAutoSaveRolls")
  );
} catch (err) {
  console.log("AR5E-DEBUG | could not read enableAutoSaveRolls setting:", err.message);
}

console.log("AR5E-DEBUG | dnd5e system version:", game.system.version);
console.log("AR5E-DEBUG | Foundry core version:", game.release?.display ?? game.version);
console.log(
  "AR5E-DEBUG | Region document class available:",
  typeof foundry.documents.RegionDocument
);
