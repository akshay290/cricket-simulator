import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import * as webModule from '@creasecraft/match-engine';

const require = createRequire(import.meta.url);
const legacy = require('../../../engine.js');
const engine = require('@creasecraft/match-engine');
const compatibilityModule = require('../dist/engine.legacy.js');
const browser = createContext({});
runInContext(readFileSync(new URL('../dist/engine.legacy.js', import.meta.url), 'utf8'), browser);
const browserEngine = browser.CricketEngine;

function team(id, battingOffset = 0) {
  return {
    id,
    name: id === 'home' ? 'Northbridge' : 'Stonehill Vale',
    players: Array.from({ length: 11 }, (_, position) => ({
      id: `${id}-${position}`,
      name: `Player ${position + 1}`,
      batting: 84 - 5 * position + battingOffset,
      bowling: 27 + 5 * position,
      fielding: 64,
      keeping: position === 3 ? 74 : 15,
      style: position % 2 ? 'Pace' : 'Off break',
      form: 58,
      fatigue: 11,
    })),
  };
}

function matchOptions(format, seed, options = {}) {
  return { home: team('home'), away: team('away'), format, seed, ...options };
}

function serialized(value) {
  return JSON.stringify(value);
}

test('browser and server engines agree with the existing engine in all four formats', () => {
  for (const format of ['T20', 'ODI', 'FC', 'TEST']) {
    for (const [index, pitch] of ['Balanced', 'Green', 'Dry', 'Flat'].entries()) {
      const options = matchOptions(format, index + 42, { pitch });
      const expected = serialized(legacy.simulate(legacy.createMatch(options)));
      assert.equal(serialized(engine.simulate(engine.createMatch(options))), expected, `${format} ${pitch} on Node.js`);
      assert.equal(serialized(webModule.simulate(webModule.createMatch(options))), expected, `${format} ${pitch} as an ES module`);
      assert.equal(serialized(browserEngine.simulate(browserEngine.createMatch(options))), expected, `${format} ${pitch} in browser script`);
    }
  }
});

test('in-progress matches from the existing engine resume without changing the delivery log', () => {
  for (const format of ['T20', 'ODI', 'FC', 'TEST']) {
    const match = legacy.createMatch(matchOptions(format, 700));
    for (let ball = 0; ball < 13; ball += 1) legacy.playBall(match);
    const saved = serialized(match);
    const expected = serialized(legacy.simulate(match));
    assert.equal(serialized(engine.simulate(JSON.parse(saved))), expected, format);
    assert.equal(serialized(browserEngine.simulate(JSON.parse(saved))), expected, format);
  }
});

test('manual declaration, follow-on, and a replacement ball survive the import', () => {
  const match = legacy.createMatch(matchOptions('TEST', 194, { humanTeamIds: ['home', 'away'] }));
  const firstInnings = legacy.currentInnings(match);
  while (firstInnings.balls < 480 && match.inningsIndex === 0) legacy.playOver(match);
  assert.equal(match.inningsIndex, 0);
  assert.equal(legacy.canTakeNewBall(match), true);
  const migrated = JSON.parse(serialized(match));
  assert.equal(engine.takeNewBall(migrated), legacy.takeNewBall(match));
  assert.equal(engine.declareInnings(migrated), legacy.declareInnings(match));
  const trailingInnings = legacy.currentInnings(match);
  while (trailingInnings.balls < 6) legacy.playBall(match);
  while (engine.currentInnings(migrated).balls < 6) engine.playBall(migrated);
  assert.equal(engine.declareInnings(migrated), legacy.declareInnings(match));
  assert.equal(migrated.followOn?.decision, null);
  assert.equal(engine.chooseFollowOn(migrated, true), legacy.chooseFollowOn(match, true));
  assert.equal(serialized(engine.simulate(migrated)), serialized(legacy.simulate(match)));
});

test('a tied cup match can use the same Super Over engine in either runtime', () => {
  const options = matchOptions('T20', 52, { firstBattingId: 'away' });
  const expected = serialized(legacy.playSuperOver(options));
  assert.equal(serialized(engine.playSuperOver(options)), expected);
  assert.equal(serialized(compatibilityModule.playSuperOver(options)), expected);
  assert.equal(serialized(browserEngine.playSuperOver(options)), expected);
});

for (const rules of [engine.T20_SITUATIONAL_RULES, engine.T20_SITUATIONAL_RULES_V2, engine.T20_LEARNED_RULES,
  engine.T20_LEARNED_RULES_V2, engine.T20_LEARNED_RULES_V2_CHASE, engine.T20_LEARNED_RULES_V2_TEMPO, engine.T20_ERA_AWARE_RULES]) {
  test(rules.version + ' replays identically across Node, ESM, and browser', () => {
    const options = matchOptions('T20', 907, {
      engineVersion: 'v2', t20Calibration: rules.version,
    });
    const match = engine.createMatch(options);
    assert.equal(match.t20Calibration.version, rules.version);
    while (match.inningsIndex === 0 && match.innings[0].balls < 48) engine.playBall(match, true);
    const saved = serialized(match);
    const expected = serialized(engine.simulate(match));
    assert.equal(serialized(legacy.simulate(JSON.parse(saved))), expected);
    assert.equal(serialized(webModule.simulate(JSON.parse(saved))), expected);
    assert.equal(serialized(browserEngine.simulate(JSON.parse(saved))), expected);
    assert.throws(() => engine.createMatch({ ...options, format: 'ODI' }), /Unsupported calibration/);
  
    const baseline = engine.simulate(engine.createMatch({ ...options, t20Calibration: engine.T20_LEAGUE_CALIBRATION.version }));
    const situational = JSON.parse(expected);
    assert.notDeepEqual(situational.innings.map(inning => inning.events), baseline.innings.map(inning => inning.events));
  });
}
