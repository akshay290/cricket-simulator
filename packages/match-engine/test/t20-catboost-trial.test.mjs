import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import engine from '../dist/engine.js';
import browserEngine from '../dist/engine.legacy.js';
import trialModule from '../dist/t20-catboost-trial.js';

const { catBoostTrialOutcome, catBoostTrialProbabilities, t20CatBoostTrial } = trialModule;
const { version } = engine.T20_CATBOOST_TRIAL_RULES;
const team = id => ({ id, name: id, players: Array.from({ length: 11 }, (_, index) => ({
  id: id + '-' + index, name: 'Player ' + index, batting: 82 - 4 * index, bowling: 24 + 5 * index,
  fielding: 65, keeping: index === 5 ? 78 : 12, style: index % 2 ? 'Bowling' : 'Wrist Spin',
})) });
const matchOptions = { home: team('home'), away: team('away'), engineVersion: 'v2', format: 'T20', seed: 500 };
const opening = { balls: 0, runs: 0, wickets: 0, inningsIndex: 0, target: null, strikerBalls: 0, nonStrikerBalls: 0,
  partnershipBalls: 0, partnershipRuns: 0, recentWickets6: 0, recentWickets12: 0, ballsSinceWicket: null,
  strikerPosition: 0, nonStrikerPosition: 1, recentWicketWeight: 0 };
const chase = { ...opening, balls: 114, runs: 177, wickets: 7, inningsIndex: 1, target: 178,
  strikerBalls: 18, nonStrikerBalls: 4, partnershipBalls: 7, partnershipRuns: 6,
  recentWickets6: 1, recentWickets12: 2, ballsSinceWicket: 2 };

test('the packed trial reproduces the frozen CatBoost opening and one-run chase odds', () => {
  const { fingerprint, depth, treeCount, splitCount, ...identity } = t20CatBoostTrial;
  assert.equal(createHash('sha256').update(JSON.stringify(identity)).digest('hex'), fingerprint);
  assert.equal(treeCount, 150);
  assert.equal(depth, 5);
  assert.equal(splitCount, 287);
  const originalOpening = [.530065967226975, .25407310327293453, .034261029199105474, .0065090569790745775,
    .12892981315417745, .016606562706279204, .029554467461453758];
  const originalChase = [.2700657699140176, .32745518589196904, 0, 0,
    .1674365999764938, .13909635604038256, .0959460881771371];
  for (const [state, original] of [[opening, originalOpening], [chase, originalChase]]) {
    const rebuilt = catBoostTrialProbabilities(state);
    assert(rebuilt.every((probability, index) => Math.abs(probability - original[index]) < 1e-14));
  }
  const draws = [.12, .85];
  assert.equal(catBoostTrialOutcome(opening, () => draws.shift()), 4);
  assert.equal(catBoostTrialOutcome(opening, () => .5), -1);
});

test('trial matches pin their model and resume identically through the browser bundle', () => {
  assert.equal(engine.createMatch(matchOptions).t20Calibration, undefined);
  assert.throws(() => engine.createMatch({ ...matchOptions, format: 'ODI', t20Calibration: version }), /Unsupported calibration/);
  const match = engine.createMatch({ ...matchOptions, t20Calibration: version });
  assert.equal(match.t20Calibration.version, version);
  assert.equal(match.t20Calibration.modelFingerprint, t20CatBoostTrial.fingerprint);
  for (let ball = 0; ball < 24; ball++) engine.playBall(match, true);
  const saved = JSON.parse(JSON.stringify(match));
  const invalid = structuredClone(saved);
  invalid.t20Calibration.modelFingerprint = 'incorrect';
  const original = JSON.stringify(invalid);
  assert.throws(() => engine.playBall(invalid), /original trained T20 model/);
  assert.equal(JSON.stringify(invalid), original);
  assert.equal(JSON.stringify(browserEngine.simulate(saved)), JSON.stringify(engine.simulate(match)));
});

test('the preview combines trial and weighted rules without drawing from the match', () => {
  const trial = engine.createMatch({ ...matchOptions, t20Calibration: version });
  const weighted = engine.createMatch({ ...matchOptions, t20Calibration: 't20-situational-v2' });
  const bowler = trial.innings[0].bowlingTeamId + '-8';
  const source = JSON.stringify(trial);
  const baseline = engine.previewT20CleanOdds(weighted, opening, bowler, 64);
  const catBoost = catBoostTrialProbabilities(opening);
  const expected = baseline.map((probability, index) => (probability + catBoost[index]) / 2);
  assert.deepEqual(engine.previewT20CleanOdds(trial, opening, bowler, 64), expected);
  assert.equal(JSON.stringify(trial), source);
});
