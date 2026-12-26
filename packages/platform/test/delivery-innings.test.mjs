import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const engine = require('../../../engine.js');
const source = await readFile(new URL('../src/delivery-innings.ts', import.meta.url), 'utf8');
const dismissalSource = await readFile(new URL('../src/bowler-dismissals.ts', import.meta.url), 'utf8');
const auditSource = await readFile(new URL('../src/realism-observations.ts', import.meta.url), 'utf8');
function moduleSource(text) {
  const { outputText } = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}
const inningsSource = source
  .replace("from './bowler-dismissals'", `from '${moduleSource(dismissalSource)}'`)
  .replace("from './realism-observations'", `from '${moduleSource(auditSource)}'`);
const { comparePracticeInnings: compareT20Innings } = await import(moduleSource(inningsSource));

function options() {
  const lineup = Array.from({ length: 11 }, (_, index) => ({
    id: 'player-' + index,
    name: 'Player ' + index,
    batting: 85 - index * 2,
    bowling: 85 - index * 2,
    fielding: 52,
    keeping: index === 10 ? 85 : 20,
    form: 57,
    fatigue: 20,
    style: index === 3 ? 'Finger spin' : 'Pace',
    attributes: {
      batting: { defence: 35 + index },
      bowling: { accuracy: 35 + index },
      keeping: { takesPace: index === 10 ? 85 : 20 },
    },
  }));
  return {
    lineup,
    plan: { intent: 'balanced', toss: 'auto', pitch: 'Balanced', keeperId: 'player-10', bowlers: lineup.slice(0, 5).map(player => player.id) },
    pitch: engine.resolvePitchProfile('Balanced'),
    batterId: 'player-0',
    bowlerId: 'player-1',
    keeperId: 'player-10',
    ratings: {},
    seed: 8,
  };
}

function assertScorecard(innings, lineup) {
  assert.deepEqual(innings.batting.map(row => row.id), lineup.map(player => player.id));
  assert.equal(innings.runs, innings.batting.reduce((runs, row) => runs + row.runs, innings.extras.total));
  assert.equal(innings.wickets, innings.batting.filter(row => row.dismissal).length);
  assert.equal(innings.balls, innings.bowling.reduce((balls, row) => balls + row.balls, 0));
  assert.ok(innings.bowling.every(row => row.balls <= 24));
  assert.equal(innings.allOut, innings.wickets === 10);
  assert.ok(innings.allOut ? innings.balls <= 120 : innings.balls === 120);
}

test('lab plays a complete T20 innings for the saved batting order and repeats its scorecard for the same seed', () => {
  const input = options();
  const comparison = compareT20Innings(engine, input);
  assert.deepEqual(comparison.before, comparison.after);
  assert.deepEqual(compareT20Innings(engine, input), comparison);
  assertScorecard(comparison.before, input.lineup);
});

test('rating changes apply only to the relevant practice roles and do not change their source', () => {
  const input = options();
  const before = compareT20Innings(engine, input).before;
  input.ratings = { batter: { defence: 100 }, bowler: { accuracy: 100 }, pitch: { seam: 100 } };
  const original = structuredClone(input);
  const configs = [];
  const inspectionEngine = {
    ...engine,
    createMatch(config) {
      configs.push(config);
      return engine.createMatch(config);
    },
  };
  const comparison = compareT20Innings(inspectionEngine, input);
  const config = configs.at(-1);
  assert.deepEqual(input, original);
  assert.deepEqual(comparison.before, before);
  assert.notDeepEqual(comparison.before, comparison.after);
  assertScorecard(comparison.after, input.lineup);
  assert.equal(config.home.players[0].attributes.batting.defence, 100);
  assert.equal(config.home.players[1].attributes.bowling.accuracy, 36);
  assert.equal(config.away.players[0].attributes.batting.defence, 35);
  assert.equal(config.away.players[1].attributes.bowling.accuracy, 100);
  assert.equal(config.pitchProfile.seam, 100);
  assert.equal(config.pitchProfile.boundaryMetres, original.pitch.boundaryMetres);
});

test('missing XI players are not substituted into the saved practice lineup', () => {
  const input = options();
  input.batterId = 'outside-xi';
  input.bowlerId = 'outside-xi';
  input.fielderId = 'outside-xi';
  input.ratings = { batter: { defence: 100 }, bowler: { accuracy: 100 }, fielders: { catching: 100 } };
  const comparison = compareT20Innings(engine, input);
  assert.deepEqual(comparison.before, comparison.after);
  assert.throws(() => compareT20Innings(engine, { ...input, lineup: input.lineup.slice(1) }), /eleven different players/);
});
