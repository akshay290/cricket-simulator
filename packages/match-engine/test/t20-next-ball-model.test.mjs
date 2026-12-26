import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import modelModule from '../dist/t20-next-ball-model.js';
import artifact from '../dist/t20-learned-v1-model.js';
import calibrationArtifact from '../dist/t20-learned-v2-calibration.js';
import eraArtifact from '../dist/t20-era-aware-v1-model.js';
import engine from '../dist/engine.js';

const require = createRequire(import.meta.url);
const { calibratedNextBallLogAdjustments, nextBallLogAdjustments, CLEAN_T20_OUTCOMES } = modelModule;
const { t20LearnedV1 } = artifact;
const { t20LearnedV2, t20LearnedV2Chase, t20LearnedV2Tempo } = calibrationArtifact;
const { t20EraAwareV1 } = eraArtifact;
const team = id => ({
  id, name: id, players: Array.from({length: 11}, (_, i) => ({
    id: id + '-' + i, name: 'Player ' + i, batting: 82 - 4 * i, bowling: 24 + 5 * i, fielding: 65,
    keeping: i === 5 ? 78 : 12, style: i % 2 ? 'Bowling' : 'Wrist Spin', form: 55, fatigue: 13,
  })),
});
const options = { home: team('home'), away: team('away'), seed: 500, engineVersion: 'v2', format: 'T20' };
const state = {
  balls: 102, runs: 150, wickets: 5, target: 187, inningsIndex: 1, strikerBalls: 1, nonStrikerBalls: 25,
  partnershipBalls: 2, partnershipRuns: 1, ballsSinceWicket: 2, recentWickets6: 1, recentWickets12: 1,
  recentWicketWeight: 1 - 2 / 12, strikerPosition: 6, nonStrikerPosition: 4,
};
const digest = match => createHash('sha256').update(JSON.stringify(match)).digest('hex');

test('the tempo revision blends death-over odds and eases only a single powerplay loss', () => {
  const previous = engine.createMatch({ ...options, t20Calibration: 't20-learned-v2.1' });
  const revised = engine.createMatch({ ...options, t20Calibration: 't20-learned-v2.2' });
  const { fingerprint, ...parameters } = t20LearnedV2Tempo;
  const calibration = Object.fromEntries(Object.entries(parameters).sort(([left], [right]) => left.localeCompare(right)));
  assert.equal(fingerprint, digest({ rules: 't20-learned-v2.2', calibration }));
  assert.equal(revised.t20Calibration.modelFingerprint, fingerprint);
  const bowler = revised.innings[0].bowlingTeamId + '-8';
  const middle = { ...state, target: null, inningsIndex: 0, wickets: 2, runs: 123, strikerBalls: 27,
    nonStrikerBalls: 18, recentWickets6: 0, recentWickets12: 0, recentWicketWeight: 0, ballsSinceWicket: 26 };
  const forecast = (match, situation) => engine.previewT20CleanOdds(match, situation, bowler, 256);
  const boundary = odds => odds[4] + odds[5];
  const step = match => boundary(forecast(match, { ...middle, balls: 90 })) - boundary(forecast(match, { ...middle, balls: 89 }));
  assert(Math.abs(step(revised)) < Math.abs(step(previous)));
  assert(boundary(forecast(revised, { ...middle, balls: 105 })) < boundary(forecast(previous, { ...middle, balls: 105 })));
  const oneLoss = { ...middle, balls: 24, runs: 32, wickets: 1, strikerBalls: 12, nonStrikerBalls: 0,
    ballsSinceWicket: 0, recentWickets6: 1, recentWickets12: 1, recentWicketWeight: 1, lastWicketInPowerplay: true };
  assert(forecast(revised, oneLoss)[1] > forecast(previous, oneLoss)[1]);
  const twoLosses = { ...oneLoss, wickets: 2, recentWickets12: 2 };
  assert.deepEqual(forecast(revised, twoLosses), forecast(previous, twoLosses));
});

test('the era-aware profile pins its fitted rules and separate scoring context on save', () => {
  const t20Calibration = engine.T20_ERA_AWARE_RULES.version;
  assert.deepEqual(t20EraAwareV1.outcomes, CLEAN_T20_OUTCOMES);
  const standard = engine.createMatch({ ...options, t20Calibration });
  const modern = engine.createMatch({ ...options, t20Calibration, t20EraWeight: 1 });
  assert.equal(standard.t20Calibration.eraWeight, 0);
  assert.equal(modern.t20Calibration.eraWeight, 1);
  assert.equal(modern.t20Calibration.modelFingerprint, t20EraAwareV1.fingerprint);
  assert.notDeepEqual(nextBallLogAdjustments(t20EraAwareV1, state, 0), nextBallLogAdjustments(t20EraAwareV1, state, 1));
  assert.throws(() => engine.createMatch({ ...options, t20Calibration, t20EraWeight: 2 }), /era weight/);
  assert.throws(() => engine.createMatch({ ...options, t20EraWeight: 1 }), /era-aware/);

  while (modern.inningsIndex === 0 && modern.innings[0].balls < 24) engine.playBall(modern, true);
  const saved = structuredClone(modern);
  const broken = structuredClone(modern);
  delete broken.t20Calibration.eraWeight;
  const brokenHash = digest(broken);
  assert.throws(() => engine.playBall(broken), /original T20 era weight/);
  assert.equal(digest(broken), brokenHash);
  const browser = require('../../../engine.js');
  assert.equal(digest(browser.simulate(saved)), digest(engine.simulate(modern)));
});

test('the probability preview is repeatable and preserves the original match and random state', () => {
  const match = engine.createMatch({ ...options, t20Calibration: 't20-situational-v2' });
  const initial = digest(match);
  const bowler = match.innings[0].bowlingTeamId + '-8';
  const preview = engine.previewT20CleanOdds(match, state, bowler, 32);
  assert.equal(preview.length, CLEAN_T20_OUTCOMES.length);
  assert(preview.every(probability => probability > 0 && probability < 1));
  assert(Math.abs(preview.reduce((sum, p) => sum + p, 0) - 1) < 1e-12);
  assert.deepEqual(engine.previewT20CleanOdds(match, state, bowler, 32), preview);
  assert.equal(digest(match), initial);
});

test('existing standard, situational and learned T20 scorecards retain exact fingerprints', () => {
  const expected = {
    'ipl-2023-25-v2': '20707f4f05456ec4d5aff178b399c2b59dc663ffcb371727323c53d1928b5307',
    't20-situational-v1': 'b390e3172e97df488b30a4c61a9b73986c3f62c5616f9f85f8f7d1893dcfeb09',
    't20-situational-v2': 'a8a5f9d8f0bf8d7cc4ad6dcde261a6d389bbae102a5c2dea799e788824e2c52a',
    't20-learned-v1': '795f3a54e94029ecd8685a1586e12e73c9223227d97743e57c0a74cb06335ef6',
    't20-learned-v2': '88946dc2c17a5b7f583fcec6d8c959feaf9034880655990c2262b856fc784b94',
    't20-learned-v2.1': 'a3e12672d10e6fe3d056e866818e9d4d808de7de3a9bcbc02459297db4764e4c',
  };
  for (const [t20Calibration, fingerprint] of Object.entries(expected)) {
    const match = engine.createMatch({ ...options, t20Calibration });
    delete match.fieldingTraceVersion;
    assert.equal(digest(engine.simulate(match)), fingerprint, t20Calibration);
  }
});

test('the calibrated profile boosts scoring, protects the tail and pins its own coefficients', () => {
  const { fingerprint, ...parameters } = t20LearnedV2;
  assert.equal(parameters.baseFingerprint, t20LearnedV1.fingerprint);
  const calibration = Object.fromEntries(Object.entries(parameters).sort(([left], [right]) => left.localeCompare(right)));
  assert.equal(fingerprint, digest({ rules: 't20-learned-v2', calibration }));

  const activeTail = { ...state, wickets: 8 };
  const withoutCorrection = nextBallLogAdjustments(t20LearnedV1, activeTail);
  const revised = calibratedNextBallLogAdjustments(t20LearnedV1, t20LearnedV2, activeTail);
  const bound = score => Math.min(parameters.maxLogAdjustment, Math.max(-parameters.maxLogAdjustment, score));
  assert(Math.abs(revised[5] - bound(parameters.residualScale * withoutCorrection[5] + parameters.runLogAdjustment)) < 1e-12);
  const tailWicketEffect = parameters.wicketLogAdjustment + parameters.tailWicketLogAdjustment;
  assert(Math.abs(revised[6] - bound(parameters.residualScale * withoutCorrection[6] + tailWicketEffect)) < 1e-12);
  assert(parameters.runLogAdjustment > 0 && parameters.tailWicketLogAdjustment < 0);

  const match = engine.createMatch({ ...options, t20Calibration: 't20-learned-v2' });
  assert.equal(match.t20Calibration.modelFingerprint, fingerprint);
  const broken = structuredClone(match);
  broken.t20Calibration.modelFingerprint = t20LearnedV1.fingerprint;
  const originalBroken = digest(broken);
  assert.throws(() => engine.playBall(broken), /original trained T20 model/);
  assert.equal(digest(broken), originalBroken);
});

test('the chase revision changes only final-wicket chase odds and pins those rules', () => {
  const { fingerprint, ...parameters } = t20LearnedV2Chase;
  const calibration = Object.fromEntries(Object.entries(parameters).sort(([left], [right]) => left.localeCompare(right)));
  assert.equal(fingerprint, digest({ rules: 't20-learned-v2.1', calibration }));

  const before = situation => calibratedNextBallLogAdjustments(t20LearnedV1, t20LearnedV2, situation);
  const after = situation => calibratedNextBallLogAdjustments(t20LearnedV1, t20LearnedV2Chase, situation);
  const ninthWicketInFirst = { ...state, wickets: 9, inningsIndex: 0, target: null };
  const eighthWicketInChase = { ...state, wickets: 8 };
  const ninthWicketInChase = { ...state, wickets: 9 };
  assert.deepEqual(after(ninthWicketInFirst), before(ninthWicketInFirst));
  assert.deepEqual(after(eighthWicketInChase), before(eighthWicketInChase));
  assert.deepEqual(after(ninthWicketInChase).slice(0, 6), before(ninthWicketInChase).slice(0, 6));
  assert(after(ninthWicketInChase)[6] > before(ninthWicketInChase)[6]);

  const oldMatch = engine.createMatch({ ...options, seed: 513, t20Calibration: 't20-learned-v2' });
  const newMatch = engine.createMatch({ ...options, seed: 513, t20Calibration: 't20-learned-v2.1' });
  assert.equal(newMatch.t20Calibration.modelFingerprint, fingerprint);
  engine.simulate(oldMatch);
  engine.simulate(newMatch);
  const prefixEnd = oldMatch.innings[1].events.findIndex(event => event.wickets === 9) + 1;
  assert(prefixEnd > 0);
  assert.deepEqual(newMatch.innings[0], oldMatch.innings[0]);
  assert.deepEqual(newMatch.innings[1].events.slice(0, prefixEnd), oldMatch.innings[1].events.slice(0, prefixEnd));
});

test('the learned model is bounded, changes with context and stays pinned across resumption', () => {
  assert(t20LearnedV1);
  assert.deepEqual(t20LearnedV1.outcomes, CLEAN_T20_OUTCOMES);
  assert.match(t20LearnedV1.fingerprint, /^[a-f0-9]{64}$/);
  const late = nextBallLogAdjustments(t20LearnedV1, state);
  assert(late.every(value => Number.isFinite(value) && Math.abs(value) <= t20LearnedV1.maxLogAdjustment));
  assert.notDeepEqual(nextBallLogAdjustments(t20LearnedV1, { ...state, balls: 113, runs: 186 }), late);

  const match = engine.createMatch({ ...options, t20Calibration: 't20-learned-v1' });
  assert.equal(match.t20Calibration.modelFingerprint, t20LearnedV1.fingerprint);
  while (match.inningsIndex === 0 && match.innings[0].balls < 45) engine.playBall(match, true);
  const saved = structuredClone(match);
  const broken = structuredClone(match);
  broken.t20Calibration.modelFingerprint = 'wrong model';
  const originalBroken = digest(broken);
  assert.throws(() => engine.playBall(broken), /original trained T20 model/);
  assert.equal(digest(broken), originalBroken);

  const browserCompatibility = require('../../../engine.js');
  assert.equal(digest(browserCompatibility.simulate(saved)), digest(engine.simulate(match)));
});
