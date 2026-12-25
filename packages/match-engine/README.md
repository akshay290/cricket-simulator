# Shared match engine

The TypeScript engine exposes its inputs and serializable match state as types. Existing matches resume with their original seeded deliveries, decisions and scorecards. New fixtures can opt into the weighted delivery model.

```sh
npm ci
npm test
```

The package exports an ES module for Vite and a CommonJS module for Node.js, with type declarations for both. The build also creates `dist/engine.legacy.js`, a compatibility bundle for the current browser script and CommonJS loading paths. The build writes only inside this package.

The compatibility tests compare all four formats and the Super Over in both runtimes, including matches resumed mid-over and a Test with a new ball, declarations, and a follow-on. The browser game and the existing server load the generated compatibility bundle from the root `engine.js`. Update the TypeScript source when changing match rules, then rebuild and verify the compatibility bundle before replacing the root copy.

## Weighted deliveries

Set `engineVersion: 'v2'` when creating a new fixture. Omitted versions and existing serialized fixtures continue with the original delivery path. Use `resolvePlayerAttributes(player)` to turn the four historical aggregates into a deterministic skill profile, or supply individual overrides in `player.attributes.batting`, `.bowling`, `.fielding`, `.keeping`, and `.consistency`. Use `resolvePitchProfile(pitch, overrides)` to inspect the preset and change seam, grip, carry, irregular bounce, rough, outfield speed, boundary length, dew, swing and wear. Teams may supply a `fieldPreset` of `balanced`, `attacking`, or `boundary`.

The version, normalized player and pitch inputs, seeded form variation, fatigue and RNG state survive JSON save/reload. Weighted deliveries resolve legality, contact, actual fielder or keeper conversion, then the scoring rules. Event details expose bat runs, individual extras, legal-ball status, completed runs, bowler concessions, dismissals and fielder IDs. Per-format phase distributions and coefficients are starter values for calibration. Field coverage uses presets, and the conditions model uses a fixed starting dew level with evolving wear and ball age.

Weighted ODI ball age follows alternate balls through the first 34 overs and a retained ball for the rest of the innings. The scorebook distinguishes wides and no-ball penalties from byes and leg byes. [ICC ODI ball rules](https://www.icc-cricket.com/news/several-changes-made-to-icc-playing-conditions), [MCC Laws 21–23](https://www.lords.org/getmedia/a4ef9f77-2a25-4f5b-a286-4601f08e6334/Laws-of-Cricket-2017-Code-4th-Edition-%282026%29_5.pdf#page=38)
