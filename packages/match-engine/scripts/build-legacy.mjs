import { readFile, writeFile } from 'node:fs/promises';

const compiled = await readFile(new URL('../dist/engine.js', import.meta.url), 'utf8');
const browserBridge = `// Generated from packages/match-engine/src/engine.ts.
(function (root) {
  const engineModule = { exports: {} };
  (function (exports) {
${compiled.trimEnd()}
  })(engineModule.exports);
  if (typeof module !== 'undefined' && module.exports) module.exports = engineModule.exports;
  root.CricketEngine = engineModule.exports;
})(globalThis);
`;
await Promise.all([
  writeFile(new URL('../dist/engine.legacy.js', import.meta.url), browserBridge),
  writeFile(new URL('../dist/esm/package.json', import.meta.url), '{"type":"module"}\n'),
]);
