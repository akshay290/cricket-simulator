import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

async function moduleSource(url, imports = {}) {
  let source = await readFile(url, 'utf8');
  for (const [name, target] of Object.entries(imports)) source = source.replace(`from '${name}'`, `from '${target}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64');
}

const load = async url => import(await moduleSource(url));
const battingApproach = await moduleSource(new URL('../../match-engine/src/t20-batting-approach.ts', import.meta.url));
const nextBallModel = await moduleSource(new URL('../../match-engine/src/t20-next-ball-model.ts', import.meta.url));
const learnedModel = await moduleSource(new URL('../../match-engine/src/t20-learned-v1-model.ts', import.meta.url));
const learnedCalibration = await moduleSource(new URL('../../match-engine/src/t20-learned-v2-calibration.ts', import.meta.url));
const eraAwareModel = await moduleSource(new URL('../../match-engine/src/t20-era-aware-v1-model.ts', import.meta.url));
const catBoostData = await moduleSource(new URL('../../match-engine/src/t20-catboost-trial-data.ts', import.meta.url));
const catBoostTrial = await moduleSource(new URL('../../match-engine/src/t20-catboost-trial.ts', import.meta.url),
  { './t20-catboost-trial-data.js': catBoostData });
const engine = await import(await moduleSource(new URL('../../match-engine/src/engine.ts', import.meta.url),
  { './t20-batting-approach.js': battingApproach, './t20-next-ball-model.js': nextBallModel,
    './t20-learned-v1-model.js': learnedModel, './t20-learned-v2-calibration.js': learnedCalibration,
    './t20-era-aware-v1-model.js': eraAwareModel, './t20-catboost-trial.js': catBoostTrial }));
const dismissals = await moduleSource(new URL('../src/bowler-dismissals.ts', import.meta.url));
const extras = await moduleSource(new URL('../src/extras-calibration.ts', import.meta.url));
const audit = await moduleSource(new URL('../src/realism-observations.ts', import.meta.url));
const { calibratedFirstClass, calibratedTest, firstClassBeforeRunOutTuning, previousTestCalibration,
  firstClassBeforeDismissalTuning, testBeforeDismissalTuning, firstClassBeforeExtrasTuning, testBeforeExtrasTuning,
  simulateRedBallMatch, simulateRedBallBatch, validRedBallCalibration } =
  await import(await moduleSource(new URL('../src/red-ball-calibration.ts', import.meta.url),
    { './bowler-dismissals': dismissals, './extras-calibration': extras, './realism-observations': audit }));
const { createFirstClassDeliveryAnalysis } = await load(new URL('../src/first-class-delivery.ts', import.meta.url));

test('Test benchmark preserves actual draws and a separate recent validation sample', async () => {
  const { seasons } = JSON.parse(await readFile(new URL('../src/test-benchmark.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(seasons), Array.from({ length: 9 }, (_, index) => String(2017 + index)));
  const train = Object.values(seasons).slice(0, 7).flat();
  const holdout = Object.values(seasons).slice(7).flat();
  const recent = Object.values(seasons).slice(1).flat();
  assert.equal(train.length, 270);
  assert.equal(holdout.length, 90);
  assert.equal(train.filter(([outcome]) => outcome === 'draw').length, 39);
  assert.equal(holdout.filter(([outcome]) => outcome === 'draw').length, 5);
  assert.equal(recent.length, 313);
  assert.equal(recent.filter(([outcome]) => outcome === 'draw').length, 37);
  assert.equal([...train, ...holdout].reduce((sum, [, innings]) => sum + innings.length, 0), 1349);
});

test('County Championship benchmark covers eight played seasons and reserves 2025–2026', async () => {
  const { seasons } = JSON.parse(await readFile(new URL('../src/county-benchmark.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(seasons), ['2018', '2019', '2021', '2022', '2023', '2024', '2025', '2026']);
  const matches = Object.values(seasons).flat();
  assert.equal(matches.length, 975);
  assert.equal(matches.filter(([outcome]) => outcome === 'draw').length, 377);
  assert.equal(seasons['2025'].length + seasons['2026'].length, 252);
  assert(matches.every(([, innings]) => innings.every(([, wickets]) => wickets <= 10)));
});

const team = (id) => ({ id, name: id, battingIntent: 'Cautious', players: Array.from({ length: 11 }, (_, index) => ({
  id: `${id}-${index}`, name: `Player ${index}`, batting: 75 - index * 4, bowling: 25 + index * 5,
  keeping: index === 4 ? 85 : 20, fielding: 60, style: index > 8 ? 'Finger spin' : 'Pace',
})) });

test('Red-ball audit accounts for every legal ball and preserves match results', () => {
  for (const format of ['FC', 'TEST']) {
    const request = {
      setup: { format, home: team('home'), away: team('away'), pitch: 'Balanced' },
      count: 5, seed: 74957, calibration: format === 'FC' ? calibratedFirstClass : calibratedTest,
    };
    const expected = simulateRedBallBatch(engine, request);
    const { audit, ...matches } = simulateRedBallBatch(engine, { ...request, audit: true });
    assert.deepEqual(matches, expected);
    assert.deepEqual(simulateRedBallBatch(engine, { ...request, audit: true }).audit, audit);
    const legalBalls = expected.after.flatMap(match => match.innings).reduce((sum, innings) => sum + innings.balls, 0);
    const recorded = Object.entries(audit.after).filter(([key]) => key.startsWith('age.') && key.endsWith('.runs'));
    assert.equal(recorded.reduce((sum, [, measure]) => sum + measure[1], 0), legalBalls);
  }
});

test('The Test tail practice weight applies only while seven or more wickets are down', () => {
  let tailDeliveries = 0;
  let earlierDeliveries = 0;
  const calibration = { ...calibratedTest, tailWickets: 1.4 };
  const observed = { ...engine, playBall(match, automatic) {
    const inning = match.innings[match.inningsIndex];
    const inTail = inning.wickets >= 7;
    assert.equal(match.practiceRedBallCalibration.wickets, calibration.wickets * (inTail ? calibration.tailWickets : 1));
    if (inTail) tailDeliveries++;
    else earlierDeliveries++;
    return engine.playBall(match, automatic);
  } };
  const setup = { format: 'TEST', home: team('home'), away: team('away'), pitch: 'Balanced' };
  simulateRedBallBatch(observed, { setup, seed: 74957, count: 3, baseline: calibration });
  assert(tailDeliveries > 0 && earlierDeliveries > 0);
});

test('Test batches replay the same seeds and their draws arise when the playing-time budget expires', () => {
  const states = [];
  const observed = { ...engine, createMatch(options) {
    assert.equal(options.format, 'TEST');
    const match = engine.createMatch(options);
    states.push(match);
    return match;
  } };
  const request = {
    setup: { format: 'TEST', home: team('home'), away: team('away'), pitch: 'Balanced' }, count: 5, seed: 74957,
    calibration: { ...calibratedTest, oversPerDay: 55, interruptions: 100, maxOversLost: 220 },
  };
  const result = simulateRedBallBatch(observed, request);
  assert.deepEqual(simulateRedBallBatch(engine, request), result);
  assert.equal(result.before.length, 5);
  assert.equal(result.after.length, 5);
  assert(result.after.some(match => match.outcome === 'draw'));
  assert.equal(states[0].clock.ballsPerDay, 540);
  for (const state of states.filter((_, index) => index % 2)) {
    assert(state.clock.ballsPerDay <= 330);
    assert(state.clock.balls <= 5 * state.clock.ballsPerDay);
    if (state.result.type === 'draw') assert.equal(state.clock.remainingBalls, 0);
    assert.equal(state.innings.reduce((sum, innings) => sum + innings.balls, 0), state.clock.balls);
  }

  const comparison = simulateRedBallBatch(engine, { ...request, count: 1, baseline: previousTestCalibration, calibration: calibratedTest });
  assert.deepEqual(comparison.before, [simulateRedBallMatch(engine, request.setup, request.seed, previousTestCalibration)]);
  assert.deepEqual(comparison.after, [simulateRedBallMatch(engine, request.setup, request.seed, calibratedTest)]);
});

test('First-class batches use four calendar days and allow a 96-over domestic day', () => {
  const states = [];
  const observed = { ...engine, createMatch(options) {
    assert.equal(options.format, 'FC');
    const match = engine.createMatch(options);
    states.push(match);
    return match;
  } };
  const calibration = { ...calibratedFirstClass, oversPerDay: 96, interruptions: 0 };
  assert(validRedBallCalibration('FC', calibration));
  assert(!validRedBallCalibration('TEST', calibration));
  const result = simulateRedBallBatch(observed, {
    setup: { format: 'FC', home: team('home'), away: team('away'), pitch: 'Green' }, count: 4, seed: 7634, calibration,
  });
  assert.equal(result.after.length, 4);
  for (const [index, match] of states.entries()) {
    assert.equal(match.clock.days, 4);
    assert.equal(match.clock.ballsPerDay, (index % 2 ? 96 : 90) * 6);
    assert(match.clock.balls <= 4 * match.clock.ballsPerDay);
    if (match.result.type === 'draw') assert.equal(match.clock.remainingBalls, 0);
  }
});

test('First-class commentary and statistics preserve completed balls, scores and engine state', () => {
  const request = {
    setup: { format: 'FC', home: team('home'), away: team('away'), pitch: 'Green' }, count: 3, seed: 74957,
    calibration: calibratedFirstClass,
  };
  function replay() {
    const analysis = createFirstClassDeliveryAnalysis();
    const matches = simulateRedBallBatch(engine, request, undefined, (match, seed) => {
      const snapshot = structuredClone(match);
      analysis.record(match, seed);
      assert.deepEqual(match, snapshot);
    });
    return { matches, details: analysis.result() };
  }
  const { matches, details } = replay();
  assert.deepEqual(matches, simulateRedBallBatch(engine, request));
  assert.deepEqual({ matches, details }, replay());
  assert.equal(details.matches, request.count);
  assert.equal(details.wickets, matches.after.flatMap(match => match.innings).reduce((sum, innings) => sum + innings.wickets, 0));
  assert.equal(Object.values(details.dismissals).reduce((sum, count) => sum + count, 0), details.wickets);
  assert(details.batting.classifiedControl > details.batting.controlled);
  assert(details.batting.runsByShot.drive > 0);
  assert(details.batting.wicketsByShot.miss > 0);
  assert(Object.keys(details.batting.directions).length > 3);
  assert(details.fielders.some(fielder => fielder.actions.catch));
  assert(details.commentary.innings.some(innings => innings.deliveries.some(ball => ball.timing && ball.direction)));
  for (const [index, innings] of details.commentary.innings.entries()) {
    const official = matches.after[0].innings[index];
    assert.equal(innings.deliveries.at(-1).score, `${official.runs}/${official.wickets}`);
  }
});

test('County and Test fielding benchmarks count each recorded dismissal once', async () => {
  for (const format of ['county', 'test']) {
    const fielding = JSON.parse(await readFile(new URL(`../src/${format}-fielding-benchmark.json`, import.meta.url), 'utf8'));
    const { seasons } = JSON.parse(await readFile(new URL(`../src/${format}-benchmark.json`, import.meta.url), 'utf8'));
    assert.deepEqual(Object.keys(fielding), Object.keys(seasons));
    for (const [year, matches] of Object.entries(seasons)) {
      const wickets = matches.flatMap(([, innings]) => innings).reduce((total, [, lost]) => total + lost, 0);
      assert.equal(Object.values(fielding[year]).reduce((total, count) => total + count, 0), wickets);
    }
  }
});

test('The first-class run-out control preserves earlier presets and supports disabling run-outs', () => {
  const setup = { format: 'FC', home: team('home'), away: team('away'), pitch: 'Balanced' };
  const seed = 74957;
  const baseline = firstClassBeforeRunOutTuning;
  const withoutNewControl = { ...baseline, runOuts: undefined };
  assert.deepEqual(simulateRedBallMatch(engine, setup, seed, baseline),
    simulateRedBallMatch(engine, setup, seed, withoutNewControl));

  function inspect(runOuts) {
    const analysis = createFirstClassDeliveryAnalysis();
    const calibration = { ...baseline, runOuts };
    simulateRedBallBatch(engine, { setup, seed, count: 8, baseline, calibration }, undefined, analysis.record);
    return analysis.result();
  }
  const regular = inspect(1);
  const disabled = inspect(0);
  assert(regular.dismissals.runOut > 0);
  assert.equal(disabled.dismissals.runOut ?? 0, 0);
  assert(disabled.wickets > 0);
});

test('red-ball dismissal calibration preserves scores, wickets, run-outs and draws', () => {
  const outcomes = match => ({ ...match, innings: match.innings.map(({ dismissals, ...innings }) => innings) });
  for (const [format, before, after] of [
    ['FC', firstClassBeforeDismissalTuning, firstClassBeforeExtrasTuning],
    ['TEST', testBeforeDismissalTuning, testBeforeExtrasTuning],
  ]) {
    const setup = { format, home: team('home'), away: team('away'), pitch: 'Green' };
    const result = simulateRedBallBatch(engine, { setup, count: 12, seed: 74957, baseline: before, calibration: after });
    assert.deepEqual(result.before.map(outcomes), result.after.map(outcomes));
    assert.notDeepEqual(result.before, result.after);
  }
});

test('county no-balls cost two runs and Test no-balls cost one without counting as legal deliveries', () => {
  for (const [format, preset, penalty] of [['FC', calibratedFirstClass, 2], ['TEST', calibratedTest, 1]]) {
    const setup = { format, home: team('home'), away: team('away'), pitch: 'Green' };
    let noBalls = 0;
    const observed = { ...engine, playBall(match, automatic) {
      const event = engine.playBall(match, automatic);
      if (event?.extras?.noBalls) {
        noBalls++;
        assert.equal(event.extras.noBalls, penalty);
        assert.equal(event.legal, false);
      }
      return event;
    } };
    const result = simulateRedBallMatch(observed, setup, 74957, preset);
    assert(noBalls > 0);
    assert.equal(result.innings.reduce((sum, innings) => sum + innings.extras.noBalls, 0), noBalls * penalty);
  }
});

test('red-ball extras benchmarks cover exactly the legal balls in the match benchmarks', async () => {
  for (const format of ['county', 'test']) {
    const extras = JSON.parse(await readFile(new URL(`../src/${format}-extras-benchmark.json`, import.meta.url), 'utf8'));
    const { seasons } = JSON.parse(await readFile(new URL(`../src/${format}-benchmark.json`, import.meta.url), 'utf8'));
    for (const [year, matches] of Object.entries(seasons)) {
      const balls = matches.flatMap(([, innings]) => innings).reduce((total, [, , legal]) => total + legal, 0);
      assert.equal(extras[year].balls, balls);
      assert.equal(extras[year].sizes.length, 4);
    }
  }
});
