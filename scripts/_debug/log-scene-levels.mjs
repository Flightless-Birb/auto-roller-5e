// Diagnostic macro for auto-roller-5e — NOT part of the module, paste-and-run only.
//
// Usage: create a new Foundry "Script" macro (as the GM) and run it any time, ideally on
// a scene with Scene Levels configured (multiple stories). Dumps every token's `.level`
// value plus the scene's level definitions, and — if you select a token first — checks
// includedInLevel()/locatedInLevel() against every other token on the scene so we can see
// how they actually behave versus a plain equality check.

console.log(
  "AR5E-DEBUG | scene.levels:",
  canvas.scene?.levels ? [...canvas.scene.levels].map((l) => ({ id: l.id, name: l.name, elevation: l.elevation })) : canvas.scene?.levels
);

for (const token of canvas.tokens.placeables) {
  console.log(`AR5E-DEBUG | token "${token.name}"`, {
    level: token.document.level,
    elevation: token.document.elevation,
    hasIncludedInLevel: typeof token.document.includedInLevel,
    hasLocatedInLevel: typeof token.document.locatedInLevel,
  });
}

const selected = canvas.tokens.controlled[0];
if (selected) {
  console.log(`AR5E-DEBUG | comparing against selected token "${selected.name}", level =`, selected.document.level);
  for (const token of canvas.tokens.placeables) {
    if (token === selected) continue;
    const equalityCheck = token.document.level === selected.document.level;
    let includedResult;
    let locatedResult;
    try {
      includedResult = token.document.includedInLevel?.(selected.document.level);
    } catch (err) {
      includedResult = `ERROR: ${err.message}`;
    }
    try {
      locatedResult = token.document.locatedInLevel?.(selected.document.level);
    } catch (err) {
      locatedResult = `ERROR: ${err.message}`;
    }
    console.log(`AR5E-DEBUG | "${selected.name}" vs "${token.name}" ->`, {
      equalityCheck,
      includedInLevelResult: includedResult,
      locatedInLevelResult: locatedResult,
    });
  }
} else {
  console.log("AR5E-DEBUG | select a token first to run pairwise level comparisons.");
}
