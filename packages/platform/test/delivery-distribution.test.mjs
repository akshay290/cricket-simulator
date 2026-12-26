import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

async function moduleSource(url, imports = {}) {
  let source = await readFile(url, 'utf8');
  for (const [name, target] of Object.entries(imports)) source = source.replace(`from '${name}'`, `from '${target}'`);
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');
}

const battingApproach = await moduleSource(new URL('../../match-engine/src/t20-batting-approach.ts', import.meta.url));
const nextBallModel = await moduleSource(new URL('../../match-engine/src/t20-next-ball-model.ts', import.meta.url));
const learnedModel = await moduleSource(new URL('../../match-engine/src/t20-learned-v1-model.ts', import.meta.url));
const learnedCalibration = await moduleSource(new URL('../../match-engine/src/t20-learned-v2-calibration.ts', import.meta.url));
const eraAwareModel = await moduleSource(new URL('../../match-engine/src/t20-era-aware-v1-model.ts', import.meta.url));
const catBoostData = await moduleSource(new URL('../../match-engine/src/t20-catboost-trial-data.ts', import.meta.url));
const catBoostTrial = await moduleSource(new URL('../../match-engine/src/t20-catboost-trial.ts', import.meta.url),
  { './t20-catboost-trial-data.js': catBoostData });
const engineModule = await moduleSource(new URL('../../match-engine/src/engine.ts', import.meta.url),
  { './t20-batting-approach.js': battingApproach, './t20-next-ball-model.js': nextBallModel,
    './t20-learned-v1-model.js': learnedModel, './t20-learned-v2-calibration.js': learnedCalibration,
    './t20-era-aware-v1-model.js': eraAwareModel, './t20-catboost-trial.js': catBoostTrial });
const engine = await import(engineModule);
const dismissals = await moduleSource(new URL('../src/bowler-dismissals.ts', import.meta.url));
const extras = await moduleSource(new URL('../src/extras-calibration.ts', import.meta.url));
const audit = await moduleSource(new URL('../src/realism-observations.ts', import.meta.url));
const innings = await moduleSource(new URL('../src/delivery-innings.ts', import.meta.url),
  { './bowler-dismissals': dismissals, './realism-observations': audit });
const { calibratedOdi, calibratedT20, initialShape, simulateDistribution, summarizeSamples, validScoringShape, scoreDistributionGap, wicketDistributionGap } = await import(await moduleSource(
  new URL('../src/delivery-distribution.ts', import.meta.url),
  { './delivery-innings': innings, '../../match-engine/src/engine': engineModule, './bowler-dismissals': dismissals,
    './extras-calibration': extras, './realism-observations': audit },
));

function request() {
  const lineup = Array.from({ length: 11 }, (_, i) => ({
    id: `player-${i}`, name: `Player ${i}`, batting: 75 - i * 3, bowling: 74 - i * 2,
    fielding: 54, keeping: i === 10 ? 82 : 23, form: 50, fatigue: 4,
    style: i === 3 ? 'Finger spin' : 'Pace',
  }));
  return {
    count: 48, seed: 7634,
    inputs: {
      lineup, plan: { intent: 'balanced', toss: 'auto', keeperId: lineup[10].id, bowlers: [] },
      pitch: engine.resolvePitchProfile('Balanced'), batterId: lineup[0].id,
      bowlerId: lineup[1].id, keeperId: lineup[10].id, ratings: {},
    },
  };
}

test('The audit groups active chases and leaves seeded innings results intact', () => {
  for (const format of ['T20', 'ODI']) {
    const job = { ...request(), chaseTargets: format === 'T20' ? [175, 215] : [270, 320] };
    job.inputs.format = format;
    const expected = simulateDistribution(engine, job);
    const withAudit = { ...job, inputs: { ...job.inputs, audit: true } };
    const { audit, ...scores } = simulateDistribution(engine, withAudit);
    assert.deepEqual(scores, expected);
    assert.deepEqual(simulateDistribution(engine, withAudit).audit, audit);
    assert.equal(audit.before['opening.singles'][1], expected.beforePhases[0].balls);
    const chases = Object.entries(audit.before).filter(([label]) => label.startsWith('chase.'));
    assert(chases.length > 0);
    assert(chases.reduce((sum, [, measure]) => sum + measure[1], 0) <= job.count);
  }
});

test('Paired audit runs reproduce the previous preset and only apply the singles weight after the powerplay', () => {
  const settings = request();
  const inputs = { ...settings.inputs, audit: true };
  const previous = simulateDistribution(engine, { ...settings, inputs, shape: initialShape, calibration: calibratedT20 });
  const current = simulateDistribution(engine, {
    ...settings, inputs, shape: initialShape, calibration: { ...calibratedT20, singles: 1.4 },
    baseline: { calibration: calibratedT20, shape: initialShape },
  });
  assert.deepEqual(current.before, previous.after);
  assert.deepEqual(current.audit.before, previous.audit.after);
  assert.deepEqual(current.beforePhases[0], current.afterPhases[0]);
  const share = ([singles, balls]) => singles / balls;
  assert(share(current.audit.after['middle.singles']) > share(current.audit.before['middle.singles']));
});

test('batch scoring adjustment changes the experiment while preserving the saved setup and ground-truth wicket counts', () => {
  const original = request();
  const beforeOptions = structuredClone(original);
  const baseline = simulateDistribution(engine, original);
  const experimental = simulateDistribution(engine, {
    ...original, shape: { low: 70, centre: 70, high: 70, concentration: 2 },
  });
  assert.deepEqual(original, beforeOptions);
  assert.deepEqual(baseline.before, experimental.before);
  assert.equal(experimental.after.length, 48);
  assert.deepEqual(simulateDistribution(engine, original), baseline);
  const current = summarizeSamples(baseline.before, [130, 180]);
  const changed = summarizeSamples(experimental.after, [130, 180]);
  assert(changed.averageRuns > current.averageRuns + 5);
  assert.equal(changed.wicketCounts.reduce((a, b) => a + b), 48);
  assert(changed.inBand >= 0 && changed.inBand <= 1);
});

test('greater concentration puts the same sampled scoring conditions closer to the base', () => {
  const original = request();
  function distance(concentration) {
    const seen = new WeakSet();
    let adjustment = 0;
    const observed = {
      ...engine,
      playBall(match, automatic) {
        if (!seen.has(match)) {
          seen.add(match);
          const odds = match.practiceScoringOdds ?? 1;
          assert(odds >= .5 && odds <= 1.5);
          adjustment += Math.abs(odds - 1);
        }
        return engine.playBall(match, automatic);
      },
    };
    simulateDistribution(observed, {
      ...original, shape: { low: -50, centre: 0, high: 50, concentration },
    });
    return adjustment;
  }
  assert(distance(4) < distance(1));
  assert.equal(validScoringShape({ low: 25, centre: 0, high: 50, concentration: 1 }), false);
});

test('the IPL benchmark contains comparable innings and reconciles wickets by phase', async () => {
  const archive = JSON.parse(await readFile(new URL('../src/t20-benchmark.json', import.meta.url), 'utf8'));
  const situations = JSON.parse(await readFile(new URL('../src/t20-situation-benchmark.json', import.meta.url), 'utf8'));
  const audit = JSON.parse(await readFile(new URL('../src/realism-benchmark.json', import.meta.url), 'utf8'));
  const years = Object.keys(archive.seasons);
  assert.deepEqual(years, ['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  assert.deepEqual(years, Object.keys(audit.formats.T20));
  assert.deepEqual(Object.fromEntries(years.map(year => [year, archive.seasons[year].innings.length])), situations.matchesPerSeason);
  const auditedBalls = counts => ['opening', 'middle', 'finish'].reduce((sum, phase) => sum + (counts[`${phase}.singles`]?.[1] ?? 0), 0);
  for (const year of years) {
    const season = archive.seasons[year];
    const observations = audit.formats.T20[year];
    assert.equal(auditedBalls(observations.first), season.phases.reduce((sum, phase) => sum + phase[0], 0));
    assert.equal(['low', 'middle', 'high'].reduce((sum, group) => sum + auditedBalls(observations[group]), 0),
      season.chasePhases.reduce((sum, phase) => sum + phase[0], 0));
  }
  for (const season of Object.values(archive.seasons)) {
    assert.equal(season.chases.length, season.innings.length);
    assert.equal(season.chaseFrames.length, season.chases.length);
    assert.equal(season.phases.reduce((sum, phase) => sum + phase[2], 0),
      season.innings.reduce((sum, [, wickets]) => sum + wickets, 0));
    assert.equal(season.chasePhases.reduce((sum, phase) => sum + phase[2], 0),
      season.chases.reduce((sum, [, wickets]) => sum + wickets, 0));
    season.chases.forEach(([, wickets, target], index) => {
      assert.equal(target, season.innings[index][0] + 1);
      assert.equal(season.chaseFrames[index].reduce((sum, phase) => sum + phase[2], 0), wickets);
    });
  }
});

test('the Delivery Lab separates IPL 2026 from the calibration benchmark', async () => {
  async function jsonModule(name) {
    const source = await readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');
    return 'data:text/javascript;base64,' + Buffer.from(`export default ${source}`).toString('base64');
  }
  const [t20Reference, odiReference] = await Promise.all([jsonModule('t20-benchmark.json'), jsonModule('odi-benchmark.json')]);
  const { benchmarksFor, benchmarkFormats } = await import(await moduleSource(new URL('../src/innings-benchmark.ts', import.meta.url), {
    './t20-benchmark.json': t20Reference, './odi-benchmark.json': odiReference, './extras-calibration': extras,
  }));
  for (const chase of [false, true]) {
    const { all, training, holdout } = benchmarksFor('T20', chase);
    assert.deepEqual([all.samples.length, training.samples.length, holdout.samples.length], [475, 404, 71]);
    assert.deepEqual([all.label, training.label, holdout.label], ['IPL 2020–2026', 'IPL 2020–2025 (calibration)', 'IPL 2026 (validation)']);
  }
  assert.equal(benchmarkFormats.ODI.split, '2024');
});

test('limited-overs run-out data aligns with each innings and stays separate from league calibration', async () => {
  assert.notEqual(calibratedT20.runOuts, calibratedOdi.runOuts);
  assert.equal(engine.T20_LEAGUE_CALIBRATION.settings.runOuts, undefined);
  assert.equal(engine.T20_LEAGUE_CALIBRATION.settings.chaseRunOuts, undefined);
  for (const format of ['t20', 'odi']) {
    const { seasons } = JSON.parse(await readFile(new URL(`../src/${format}-benchmark.json`, import.meta.url), 'utf8'));
    for (const season of Object.values(seasons)) {
      assert.equal(season.runOuts.length, season.innings.length);
      season.runOuts.forEach(([first, chase], index) => {
        assert(first >= 0 && first <= season.innings[index][1]);
        assert(chase >= 0 && chase <= season.chases[index][1]);
      });
    }
  }
  const common = { ...request(), chaseTargets: [180, 200, 239] };
  const regular = simulateDistribution(engine, { ...common, calibration: calibratedT20 });
  const disabled = simulateDistribution(engine, { ...common, calibration: { ...calibratedT20, chaseRunOuts: 0 } });
  assert.deepEqual(disabled.before, regular.before);
  assert(regular.after.some(innings => innings.runOuts > 0));
  assert(disabled.after.every(innings => innings.runOuts === 0));
});

test('phase counts reconcile and calibrated chase pressure affects the same targets', () => {
  const common = { ...request(), chaseTargets: [180, 200, 239] };
  const noPressure = simulateDistribution(engine, { ...common, calibration: { ...calibratedT20, pressure: 0 } });
  const pressure = simulateDistribution(engine, { ...common, calibration: { ...calibratedT20, pressure: 2 } });
  assert.deepEqual(noPressure.before, pressure.before);
  assert.notDeepEqual(noPressure.after, pressure.after);
  for (const batch of [noPressure, pressure]) {
    for (const [samples, phases] of [[batch.before, batch.beforePhases], [batch.after, batch.afterPhases]]) {
      for (const key of ['runs', 'wickets']) {
        assert.equal(phases.reduce((sum, phase) => sum + phase[key], 0), samples.reduce((sum, sample) => sum + sample[key], 0));
      }
      assert.equal(scoreDistributionGap(samples, [...samples].reverse()), 0);
      const counts = summarizeSamples(samples, [100, 200]).wicketCounts;
      assert.equal(wicketDistributionGap(counts, counts), 0);
    }
  }
});

test('a middle-overs scoring change leaves powerplay outcomes intact', () => {
  const setup = { ...request(), count: 100 };
  const neutral = simulateDistribution(engine, { ...setup, calibration: calibratedT20 });
  const slower = simulateDistribution(engine, { ...setup, calibration: { ...calibratedT20, middleScoring: .5 } });
  assert.deepEqual(neutral.before, slower.before);
  assert.deepEqual(neutral.afterPhases[0], slower.afterPhases[0]);
  const rate = result => result.afterPhases[1].runs / result.afterPhases[1].balls;
  assert(rate(slower) < rate(neutral));
});

test('a selected opposition supplies its own eleven, keeper and bowling order', () => {
  const original = request();
  const lineup = original.inputs.lineup.map(player => ({ ...player, id: `opp-${player.id}` }));
  const plan = { ...original.inputs.plan, keeperId: lineup[10].id, bowlers: [lineup[2].id] };
  const observed = { ...engine, createMatch(options) {
    assert.deepEqual(options.away.players.map(player => player.id), lineup.map(player => player.id));
    assert.equal(options.away.wicketKeeperId, plan.keeperId);
    assert.equal(options.away.bowlingOrder[0], plan.bowlers[0]);
    return engine.createMatch(options);
  } };
  const result = simulateDistribution(observed, {
    ...original, count: 8, chaseTargets: [130, 220], calibration: calibratedT20,
    inputs: { ...original.inputs, opposition: { lineup, plan } },
  });
  assert.equal(result.after.length, 8);
  const targets = [130, 220];
  const wins = result.after.filter(({ runs }, i) => runs >= targets[(original.seed - 1 + i) % targets.length]).length;
  assert.equal(result.chaseWins.after, wins);
});

test('ODI benchmark separates nine calendar years and preserves chronological validation', async () => {
  const archive = JSON.parse(await readFile(new URL('../src/odi-benchmark.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(archive.seasons), Array.from({ length: 9 }, (_, index) => String(2017 + index)));
  const values = Object.values(archive.seasons);
  assert.equal(values.slice(0, 7).reduce((total, season) => total + season.innings.length, 0), 685);
  assert.equal(values.slice(7).reduce((total, season) => total + season.innings.length, 0), 163);
  for (const season of values) {
    assert.equal(season.chases.length, season.innings.length);
    assert.equal(season.chaseFrames.length, season.chases.length);
    assert.equal(season.phases.reduce((total, phase) => total + phase[2], 0),
      season.innings.reduce((total, [, wickets]) => total + wickets, 0));
  }
});

test('ODI batches observe the 50-over and individual bowling limits and expose ODI phases', () => {
  const sample = request();
  const matches = [];
  const observed = { ...engine, createMatch(options) {
    assert.equal(options.format, 'ODI');
    const match = engine.createMatch(options);
    matches.push(match);
    return match;
  } };
  const result = simulateDistribution(observed, {
    ...sample, inputs: { ...sample.inputs, format: 'ODI' }, calibration: calibratedOdi,
  });
  assert.equal(result.after.length, sample.count);
  assert(result.afterPhases[0].balls > 36 * sample.count);
  assert(result.afterPhases[1].balls > 100 * sample.count);
  assert(result.afterPhases[2].balls > 0);
  assert(matches.some(match => match.innings[0]?.balls === 300));
  assert(matches.every(match => (match.innings[0]?.balls ?? 0) <= 300));
  assert(matches.every(match => match.innings.every(innings => innings.bowling.every(bowler => bowler.balls <= 60))));
});

test('limited-overs dismissal mixes preserve innings outcomes and stay out of league settings', () => {
  const summaries = batch => batch.after.map(({ dismissals, ...score }) => score);
  for (const [format, calibration, chaseTargets] of [
    ['ODI', calibratedOdi, [220, 250, 280]],
    ['T20', calibratedT20, [150, 180, 210]],
  ]) {
    for (const targets of [undefined, chaseTargets]) {
      const config = request();
      const inputs = { ...config.inputs, format };
      const before = simulateDistribution(engine, {
        ...config, inputs, chaseTargets: targets, calibration: { ...calibration, dismissalMix: undefined, chaseDismissalMix: undefined },
      });
      const after = simulateDistribution(engine, { ...config, inputs, chaseTargets: targets, calibration });
      assert.deepEqual(summaries(after), summaries(before));
      assert.deepEqual(after.afterPhases, before.afterPhases);
      assert.deepEqual(after.chaseWins, before.chaseWins);
      assert.notDeepEqual(after.after, before.after);
    }
  }
  assert.equal(engine.T20_LEAGUE_CALIBRATION_V1.settings.dismissalMix, undefined);
});

test('limited-overs extras line up with the first innings and chase records', async () => {
  for (const format of ['t20', 'odi']) {
    const { seasons } = JSON.parse(await readFile(new URL(`../src/${format}-benchmark.json`, import.meta.url), 'utf8'));
    for (const season of Object.values(seasons)) {
      assert.equal(season.extras.length, season.innings.length);
      for (const [index, pair] of season.extras.entries()) {
        for (const [stage, amounts] of pair.entries()) {
          assert.equal(amounts.length, 4);
          assert(amounts.every(amount => amount >= 0));
          assert(amounts.reduce((sum, amount) => sum + amount, 0) <= (stage ? season.chases : season.innings)[index][0]);
        }
      }
    }
  }
  assert.equal(engine.T20_LEAGUE_CALIBRATION_V1.settings.extras, undefined);
});
