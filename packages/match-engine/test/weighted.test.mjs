import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as esm from '@creasecraft/match-engine';

const require = createRequire(import.meta.url);
const engine = require('@creasecraft/match-engine');
const browser = require('../../../engine.js');

function legacyTeam(id) {
  return {
    id, name: id,
    players: Array.from({ length: 11 }, (_, i) => ({
      id: id + '-' + i, name: 'Player ' + i, batting: 82 - 4 * i, bowling: 24 + 5 * i,
      fielding: 65, keeping: i === 5 ? 78 : 12, style: i % 2 ? 'Bowling' : 'Wrist Spin', form: 55, fatigue: 13
    }))
  };
}

const preUpgrade = {
  T20: '05c9605eb24f0989ed4feda7074e594e408ea0cb2faab505cb24275709cdf719',
  ODI: '78ca605f4f07fb9568e05f9facb905586117e50b62bb4ec9046f70e9cdc13a0c',
  FC: '78c75a9c753a5d7e26ef727c3abe09ee2c7b2673f093ddb11246dbbdee6bf222',
  TEST: 'b268831a68e5d3ed58fe7a23a197e429eff0cf9a725c297b22780fd802594571'
};

const preCalibrationV2 = {
  T20: 'f4ba22b04a5cc8c583428c461824c945d05bee8ae1bb61dd2a3e686732dae9ac',
  ODI: 'dd5336b16210b4a70f2354842d541eb9d8583dc1e2cecf5440f237e1b584e2d3',
  FC: 'e1e2fd6ac32624def221149118f974a4d953005fbe6043ea68d965f59746aa26',
  TEST: 'ac1676d61f30c262f598c2df7f0f3f4a6e27807e0ba9fa7a07b79e9454023716',
};

function testMatch(options = {}) {
  return engine.createMatch({
    home: legacyTeam('home'), away: legacyTeam('away'), seed: 500, engineVersion: 'v2', ...options
  });
}

function sum(items, value) {
  return items.reduce((total, item) => total + value(item), 0);
}

test('legacy results retain byte-exact fingerprints captured before v2 existed', () => {
  Object.entries(preUpgrade).forEach(([format, expected], i) => {
    const match = engine.simulate(testMatch({ format, pitch: ['Balanced', 'Green', 'Dry', 'Flat'][i], seed: 30 + i, engineVersion: undefined }));
    assert.equal(match.engineVersion, undefined);
    assert.equal(createHash('sha256').update(JSON.stringify(match)).digest('hex'), expected);
  });
});

test('the first situational profile retains its exact saved-match fingerprint', () => {
  const match = testMatch({ format: 'T20', t20Calibration: 't20-situational-v1' });
  delete match.fieldingTraceVersion;
  engine.simulate(match);
  assert.equal(createHash('sha256').update(JSON.stringify(match)).digest('hex'),
    'b390e3172e97df488b30a4c61a9b73986c3f62c5616f9f85f8f7d1893dcfeb09');
});

test('profile resolvers preserve specified zero/one values, round ratings and bound physical settings', () => {
  const player = {
    id: 'legacy-1', name: 'Captain', batting: 72, bowling: 15,
    attributes: { batting: { vsFingerSpin: 0, power: 91.2 }, consistency: 1 }
  };
  const resolved = engine.resolvePlayerAttributes(player);
  assert.equal(resolved.batting.vsFingerSpin, 1);
  assert.equal(resolved.batting.power, 91);
  assert.equal(resolved.consistency, 1);
  assert(resolved.batting.defence >= 66 && resolved.batting.defence <= 78);
  assert(resolved.bowling.accuracy >= 9 && resolved.bowling.accuracy <= 21);
  assert.deepEqual(engine.resolvePlayerAttributes(player), resolved);
  assert.equal(engine.resolvePitchProfile('Dry', { grip: 0 }).grip, 0);
  assert.equal(engine.resolvePitchProfile('Dry', { boundaryMetres: 110 }).boundaryMetres, 95);
  assert(engine.resolvePitchProfile('Green').seam > engine.resolvePitchProfile('Flat').seam);
});

test('saved v2 matches without a calibration retain their pre-calibration replay', () => {
  for (const [format, expected] of Object.entries(preCalibrationV2)) {
    const match = testMatch({ format, pitch: 'Dry', seed: 617, humanTeamIds: [] });
    delete match.fieldingTraceVersion;
    for (let ball = 0; ball < 23; ball++) engine.playBall(match, true);
    const saved = JSON.stringify(match);
    for (const implementation of [engine, esm, browser]) {
      const completed = implementation.simulate(JSON.parse(saved));
      assert.equal(completed.t20Calibration, undefined);
      assert.equal(createHash('sha256').update(JSON.stringify(completed)).digest('hex'), expected, format);
    }
  }
});

test('an unknown saved engine version cannot advance the random state or delivery log', () => {
  const match = testMatch();
  match.engineVersion = 'future-version';
  const before = JSON.stringify(match);
  assert.throws(() => engine.playBall(match), /unsupported engine version/);
  assert.equal(JSON.stringify(match), before);
});

test('weighted fixtures replay exactly after serialization and reconcile across all four formats', () => {
  let noBallBatRuns = 0;
  let wides = 0;
  let unchargedExtras = 0;
  for (const format of ['T20', 'ODI', 'FC', 'TEST']) {
    for (let seed = 40; seed < 44; seed += 1) {
      const match = testMatch({ format, seed, pitch: 'Dry', pitchProfile: { dew: 24, boundaryMetres: 65 } });
      for (let i = 0; i < 17; i += 1) engine.playBall(match);
      const checkpoint = JSON.stringify(match);
      const expected = engine.simulate(match);
      assert.equal(expected.engineVersion, 'v2');
      assert.deepEqual(esm.simulate(JSON.parse(checkpoint)), expected);
      assert.deepEqual(browser.simulate(JSON.parse(checkpoint)), expected);
      for (const innings of expected.innings) {
        assert.equal(sum(innings.events, (event) => event.runs), innings.runs);
        assert.equal(sum(innings.batting, (row) => row.runs) + innings.extras.total, innings.runs);
        assert.equal(sum(innings.bowling, (row) => row.runs) + innings.extras.byes + innings.extras.legByes, innings.runs);
        assert.equal(sum(innings.bowling, (row) => row.balls), innings.balls);
        assert.equal(sum(innings.events, (event) => Number(event.legal)), innings.balls);
        assert.equal(innings.events.filter((event) => event.dismissedPlayerId !== undefined).length, innings.wickets);
        for (const event of innings.events) {
          const { wides: wide, noBalls, byes, legByes } = event.extras;
          assert.equal(event.bowlerRuns, event.batRuns + wide + noBalls);
          assert.equal(event.runs, event.bowlerRuns + byes + legByes);
          assert.equal(event.legal, wide + noBalls === 0);
          if (event.freeHit || noBalls) assert(event.dismissal === undefined || event.dismissal === 'run out');
          if (wide) assert(event.dismissal === undefined || event.dismissal === 'stumped' || event.dismissal === 'run out');
          if (noBalls && event.batRuns) noBallBatRuns += 1;
          wides += wide;
          unchargedExtras += byes + legByes;
        }
      }
    }
  }
  assert(wides > 0);
  assert(noBallBatRuns > 0);
  assert(unchargedExtras > 0);
});

function sample(scenario) {
  const team = (id) => ({
    ...legacyTeam(id),
    battingIntent: scenario.intent,
    players: legacyTeam(id).players.map((player) => ({
      ...player, batting: 56, bowling: 61, fatigue: 0, style: 'Wrist Spin',
      attributes: { batting: { vsWristSpin: scenario.technique }, consistency: 100 }
    }))
  });
  let runs = 0;
  let wickets = 0;
  let balls = 0;
  for (let seed = 100; seed < 200; seed += 1) {
    const match = testMatch({ home: team('home'), away: team('away'), seed, pitchProfile: scenario.pitch });
    const first = engine.currentInnings(match);
    while (match.inningsIndex === 0) engine.playOver(match);
    runs += first.runs;
    wickets += first.wickets;
    balls += first.balls;
  }
  return { runs: runs / balls, wickets: wickets / balls };
}

test('spin technique, pitch grip and batting intent measurably affect seeded innings', () => {
  const dry = { grip: 96, rough: 65, irregularBounce: 72 };
  const flat = { grip: 12, rough: 0, irregularBounce: 22 };
  const dryWeak = sample({ pitch: dry, technique: 22, intent: 'balanced' });
  const flatWeak = sample({ pitch: flat, technique: 22, intent: 'balanced' });
  const dryStrong = sample({ pitch: dry, technique: 88, intent: 'balanced' });
  const dryAttack = sample({ pitch: dry, technique: 22, intent: 'aggressive' });
  assert(dryWeak.wickets > flatWeak.wickets, `${dryWeak.wickets} <= ${flatWeak.wickets}`);
  assert(dryWeak.runs < flatWeak.runs, `${dryWeak.runs} >= ${flatWeak.runs}`);
  assert(dryStrong.wickets < dryWeak.wickets, `${dryStrong.wickets} >= ${dryWeak.wickets}`);
  assert(dryStrong.runs > dryWeak.runs, `${dryStrong.runs} <= ${dryWeak.runs}`);
  assert(dryAttack.runs > dryWeak.runs, `${dryAttack.runs} <= ${dryWeak.runs}`);
  assert(dryAttack.wickets > dryWeak.wickets, `${dryAttack.wickets} <= ${dryWeak.wickets}`);
});

function keepingSample(keeping) {
  const team = (id) => ({
    ...legacyTeam(id),
    wicketKeeperId: `${id}-3`,
    players: legacyTeam(id).players.map((player, index) => ({
      ...player, batting: 56, bowling: index === 3 ? 15 : 61, fielding: 55, keeping: index === 3 ? keeping : 12,
      style: 'Wrist Spin', fatigue: 0,
      attributes: index === 3
        ? { keeping: { takesSpin: keeping, stumping: keeping, reactions: keeping, standingUp: keeping }, consistency: 100 }
        : { consistency: 100 }
    }))
  });
  let dismissals = 0;
  let byes = 0;
  let balls = 0;
  for (let seed = 300; seed < 400; seed += 1) {
    const match = testMatch({ home: team('home'), away: team('away'), seed, pitch: 'Dry' });
    const first = engine.currentInnings(match);
    while (match.inningsIndex === 0) engine.playOver(match);
    dismissals += first.events.filter((event) => event.dismissal && event.fielderId === `${first.bowlingTeamId}-3`).length;
    byes += first.extras.byes;
    balls += first.balls;
  }
  return { dismissals: dismissals / balls, byes: byes / balls };
}

test('the selected keeper changes both credited dismissals and byes', () => {
  const novice = keepingSample(8);
  const specialist = keepingSample(95);
  assert(specialist.dismissals > novice.dismissals);
  assert(specialist.byes < novice.byes);
});
