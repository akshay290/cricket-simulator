import { readFile, writeFile } from 'node:fs/promises';

const names = ['t20-batting-approach', 't20-next-ball-model', 't20-learned-v1-model', 't20-learned-v2-calibration',
  't20-era-aware-v1-model', 't20-catboost-trial-data', 't20-catboost-trial', 'engine'];
const compiled = Object.fromEntries(await Promise.all(names.map(async name =>
  [name, (await readFile(new URL('../dist/' + name + '.js', import.meta.url), 'utf8')).trimEnd()]
)));
const helpers = names.slice(0, -1).map((name, index) => `  const module${index} = { exports: {} };
  (function (exports, require) {
${compiled[name]}
  })(module${index}.exports, bundledRequire);`).join('\n');
const cases = names.slice(0, -1).map((name, index) =>
  `    if (name === './${name}.js') return module${index}.exports;`).join('\n');

const browserBridge = `// Generated from packages/match-engine/src/engine.ts.
(function (root) {
  function bundledRequire(name) {
${cases}
    throw new Error('Unknown bundled match engine module: ' + name);
  }
${helpers}
  const engineModule = { exports: {} };
  (function (exports, require) {
${compiled.engine}
  })(engineModule.exports, bundledRequire);
  if (typeof module !== 'undefined' && module.exports) module.exports = engineModule.exports;
  root.CricketEngine = engineModule.exports;
})(globalThis);
`;
await Promise.all([
  writeFile(new URL('../dist/engine.legacy.js', import.meta.url), browserBridge),
  writeFile(new URL('../dist/esm/package.json', import.meta.url), '{"type":"module"}\n'),
]);
