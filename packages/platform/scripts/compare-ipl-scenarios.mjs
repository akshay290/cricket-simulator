import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

const { values } = parseArgs({ options: {
  ipl: { type: 'string' }, 'mens-t20i': { type: 'string' }, simulated: { type: 'string' },
  model: { type: 'string', default: 't20-learned-v2.1' },
  'normalize-mens-runs': { type: 'boolean' },
  'reference-scenarios': { type: 'string' },
  'ipl-holdout-ids': { type: 'string' },
  'ipl-era-breakdown': { type: 'boolean' },
  report: { type: 'string' }, csv: { type: 'string' },
} });
if (!values.ipl || !values.simulated || !values.report) throw new Error('Supply --ipl, --simulated and --report.');
if (values['normalize-mens-runs'] && !values['mens-t20i']) throw new Error('Supply --mens-t20i to normalize its runs.');
if (values['reference-scenarios'] && !values['mens-t20i']) throw new Error('Supply --mens-t20i with a reference scenario list.');
if (values['ipl-holdout-ids'] && !values['mens-t20i']) throw new Error('Supply --mens-t20i with held-out IPL IDs.');
if (values['ipl-era-breakdown'] && !values['mens-t20i']) throw new Error('Supply --mens-t20i with the full IPL archive for the era breakdown.');

const periods = [
  { id: 'all', label: 'IPL 2020–26' }, { id: 'early', label: 'IPL 2020–22' }, { id: 'recent', label: 'IPL 2023–26' },
  ...Array.from({ length: 7 }, (_, index) => ({ id: String(2020 + index), label: `IPL ${2020 + index}` })),
];
const iplEras = values['ipl-era-breakdown'] ? [
  { id: 'iplEarly', label: 'IPL 2015–19', firstYear: 2015, lastYear: 2019 },
  { id: 'iplMiddle', label: 'IPL 2020–22', firstYear: 2020, lastYear: 2022 },
  { id: 'iplRecent', label: 'IPL 2023–26', firstYear: 2023, lastYear: 2026 },
] : [];
const eraContains = (era, season) => season >= era.firstYear && season <= era.lastYear;
function iplEraPeriods(match) {
  const era = iplEras.find(item => eraContains(item, Number(match.season)));
  assert(era, `IPL season outside the era breakdown: ${match.season}`);
  return ['all', era.id];
}
const inningsTypes = [['First innings', false], ['Chase', true]];
const phases = [['powerplay', 'powerplay'], ['middle', 'middle overs'], ['death', 'death overs']];
const battingPositions = [['openers', 1, 2], ['positions 3–4', 3, 4], ['positions 5–7', 5, 7], ['positions 8–11', 8, 11]];
const wicketBuckets = [['no wickets down', 0, 0], ['one wicket down', 1, 1], ['two or more down', 2, Infinity]];
const bowlerWickets = new Set(['bowled', 'caught', 'caught and bowled', 'lbw', 'stumped', 'hit wicket']);
const isCatch = wicket => wicket.kind === 'caught' || wicket.kind === 'caught and bowled';
const boundary = event => !event.nonBoundary && (event.batRuns === 4 || event.batRuns === 6);
const ratio = (metric, unit, denominator, numerator, multiplier = 1, exposure = () => 1) => ({
  metric, unit, denominator, numerator, multiplier, exposure,
});
const inningsRuns = ratio('Average score', 'runs', 'innings', row => row.frame.runs);
const inningsWickets = ratio('Average wickets lost', 'wickets', 'innings', row => row.frame.wickets);
const allOut = ratio('All-out rate', '%', 'innings', row => Number(row.frame.wickets === 10), 100);
const firstWin = ratio('Batting-first win rate', '%', 'decided matches', row => Number(row.match.firstWon), 100);
const chaseWin = ratio('Chase success', '%', 'decided matches', row => Number(!row.match.firstWon), 100);
const runsPerOver = ratio('Team scoring rate', 'runs/over', 'legal balls', row => row.event.runs, 6, row => Number(row.event.legal));
const battingStrikeRate = ratio('Batting strike rate', 'runs/100 balls', 'balls faced', row => row.event.batRuns, 100);
const scoringMeasures = new Set([inningsRuns, runsPerOver, battingStrikeRate]);
const boundaries = ratio('Boundary rate', '%', 'legal balls', row => Number(boundary(row.event)), 100);
const bowlingStrikeRate = ratio('Bowler-credited wickets', 'per 100 balls', 'legal balls',
  row => row.event.wickets.filter(wicket => bowlerWickets.has(wicket.kind)).length, 100);
const wideRate = ratio('Wide deliveries', '%', 'attempted deliveries', row => Number(row.event.wide > 0), 100);
const noBallRate = ratio('No-ball deliveries', '%', 'attempted deliveries', row => Number(row.event.noBall > 0), 100);
const newBowlerShare = ratio('Balls from a bowler in their first six', '%', 'legal balls', row => Number(row.bowlerDelivered < 6), 100);
const catches = ratio('Caught share of dismissals', '%', 'dismissals', row => row.event.wickets.filter(isCatch).length,
  100, row => row.event.wickets.length);
const runOuts = ratio('Run-outs', 'per 100 balls', 'attempted deliveries',
  row => row.event.wickets.filter(wicket => wicket.kind === 'run out').length, 100);
const stumpings = ratio('Stumpings', 'per 100 balls', 'attempted deliveries',
  row => row.event.wickets.filter(wicket => wicket.kind === 'stumped').length, 100);
const byes = ratio('Byes conceded', 'runs/100 balls', 'attempted deliveries', row => row.event.byes, 100);
const legByes = ratio('Leg-byes conceded', 'runs/100 balls', 'attempted deliveries', row => row.event.legByes, 100);

const definitions = { innings: [], match: [], ball: [] };
function add(scope, category, label, measure, includes, note) {
  const group = definitions[scope];
  group.push({ id: `${scope}-${group.length + 1}`, category, label, measure, includes, note });
}

for (const [side, chasing] of inningsTypes) {
  const inInnings = row => row.chasing === chasing;
  for (const measure of [inningsRuns, inningsWickets, allOut]) {
    add('innings', 'Team', side, measure, inInnings);
  }
  for (const [phase, phaseLabel] of phases) {
    const inPhase = row => inInnings(row) && row.phase === phase;
    const tag = `${side} · ${phaseLabel}`;
    add('ball', 'Team', tag, runsPerOver, inPhase);
    for (const [faced, low, high] of [['0–5', 0, 5], ['6–14', 6, 14], ['15+', 15, Infinity]]) {
      add('ball', 'Batter', `${tag} · striker faced ${faced}`, boundaries,
        row => inPhase(row) && row.event.legal && row.strikerFaced >= low && row.strikerFaced <= high);
    }
    for (const [spell, low, high] of [['0–5', 0, 5], ['6–11', 6, 11], ['12+', 12, Infinity]]) {
      add('ball', 'Bowler', `${tag} · bowler delivered ${spell} legal balls`, bowlingStrikeRate,
        row => inPhase(row) && row.event.legal && row.bowlerDelivered >= low && row.bowlerDelivered <= high);
    }
    for (const measure of [wideRate, noBallRate]) add('ball', 'Bowler', tag, measure, inPhase);
    add('ball', 'Bowler', tag, newBowlerShare, row => inPhase(row) && row.event.legal);
    for (const measure of [catches, runOuts, stumpings, byes, legByes]) {
      add('ball', 'Fielding and keeping', tag, measure, inPhase,
        'Scorecard events measure recorded outcomes. Failed chances and field placements are outside this comparison.');
    }
    for (const [description, lo, hi] of [['no', 0, 0], ['one', 1, 1], ['two or more', 2, Infinity]]) {
      add('ball', 'Partnership and recovery', `${tag} · ${description} wickets in preceding six legal balls`, runsPerOver,
        row => inPhase(row) && row.recentWickets >= lo && row.recentWickets <= hi);
    }
    if (phase !== 'powerplay') {
      for (const [description, test] of [
        ['fresh striker, set partner', row => row.strikerFaced <= 5 && row.partnerFaced >= 15],
        ['both batters fresh', row => row.strikerFaced <= 5 && row.partnerFaced <= 5],
        ['both batters set', row => row.strikerFaced >= 15 && row.partnerFaced >= 15],
      ]) add('ball', 'Partnership and recovery', `${tag} · ${description}`, runsPerOver, row => inPhase(row) && test(row));
      for (const [streakLabel, test] of [['after a prior boundary', n => n === 1], ['after two or more straight boundaries', n => n >= 2]]) {
        add('ball', 'Batter', `${tag} · set striker ${streakLabel}`, boundaries,
          row => inPhase(row) && row.event.legal && row.strikerFaced >= 15 && test(row.boundaryStreak));
      }
    }
  }
  for (const [label, low, high] of battingPositions) {
    add('ball', 'Batter', `${side} · ${label}`, battingStrikeRate,
      row => inInnings(row) && row.isFaced && row.position >= low && row.position <= high);
  }
}

for (const [runsLabel, lo, hi] of [['under 40', 0, 39], ['40–49', 40, 49], ['50–59', 50, 59], ['60+', 60, Infinity]]) {
  for (const [wicketsLabel, low, high] of wicketBuckets) {
    add('match', 'Team', `Powerplay ${runsLabel} runs · ${wicketsLabel}`, firstWin,
      row => row.match.firstWon !== null && row.firstPowerplayRuns >= lo && row.firstPowerplayRuns <= hi &&
        row.firstPowerplayWickets >= low && row.firstPowerplayWickets <= high);
  }
}
for (const [label, low, high] of [['under 160', 0, 159], ['160–179', 160, 179], ['180–199', 180, 199], ['200–219', 200, 219], ['220+', 220, Infinity]]) {
  add('match', 'Chase pressure', `Target ${label}`, chaseWin,
    row => row.match.firstWon !== null && row.target !== null && row.target >= low && row.target <= high);
}
for (const [segment, loBall, hiBall] of [['powerplay', 0, 35], ['middle overs', 36, 89], ['overs 16–18', 90, 107], ['final two overs', 108, 119]]) {
  for (const [label, low, high] of [['at most 8', 0, 8], ['above 8 to 10', 8, 10], ['above 10 to 12', 10, 12], ['above 12', 12, Infinity]]) {
    add('ball', 'Chase pressure', `${segment} · need ${label} runs per over`, boundaries,
      row => row.chasing && row.event.legal && row.balls >= loBall && row.balls <= hiBall &&
        (row.requiredRate > low || low === 0) && row.requiredRate <= high);
  }
}

function readMatches(path) {
  const bytes = readFileSync(path);
  const json = path.endsWith('.gz') ? gunzipSync(bytes) : bytes;
  const data = JSON.parse(json.toString('utf8').replace(/^\uFEFF/, ''));
  assert(Array.isArray(data) && data.length, 'Expected a non-empty match array.');
  return data;
}

const existingPeriods = match => ['all', Number(match.season) < 2023 ? 'early' : 'recent', String(match.season)];

function sample(matches, periodsFor = () => ['all'], runsFactor = 1) {
  const states = new Map();
  const seasons = new Map();
  let legalBalls = 0;
  let firstRuns = 0;
  let firstWickets = 0;
  let chaseWins = 0;
  let ties = 0;
  function collect(scope, row, periodIds) {
    for (const item of definitions[scope]) {
      if (!item.includes(row)) continue;
      const { measure } = item;
      const count = measure.exposure(row);
      const contribution = measure.numerator(row);
      if (!count && !contribution) continue;
      for (const period of periodIds) {
        const key = `${item.id}|${period}`;
        const totals = states.get(key) ?? { n: 0, sum: 0 };
        totals.n += count;
        totals.sum += contribution;
        states.set(key, totals);
      }
    }
  }
  for (const match of matches) {
    assert.equal(match.innings.length, 2);
    assert([true, false, null].includes(match.firstWon));
    const periodIds = periodsFor(match);
    seasons.set(String(match.season), 1 + (seasons.get(String(match.season)) ?? 0));
    firstRuns += match.innings[0].runs;
    firstWickets += match.innings[0].wickets;
    chaseWins += Number(match.firstWon === false);
    ties += Number(match.firstWon === null);
    let firstPowerplayRuns = 0;
    let firstPowerplayWickets = 0;
    for (const [inningsIndex, frame] of match.innings.entries()) {
      const chasing = inningsIndex === 1;
      collect('innings', { chasing, frame }, periodIds);
      const faced = new Map();
      const bowled = new Map();
      const streaks = new Map();
      const wicketsAt = [];
      const order = new Map(frame.battingOrder.map((player, index) => [player, index + 1]));
      let balls = 0;
      let score = frame.prePenaltyRuns ?? 0;
      if (!chasing) firstPowerplayRuns = score;
      for (const event of frame.events) {
        const phase = balls < 36 ? 'powerplay' : balls < 90 ? 'middle' : 'death';
        const isFaced = event.legal || (event.noBall > 0 && event.batRuns > 0);
        const strikerFaced = faced.get(event.batter) ?? 0;
        const bowlerDelivered = bowled.get(event.bowler) ?? 0;
        const row = { event, phase, balls, chasing, isFaced, strikerFaced, bowlerDelivered, position: order.get(event.batter) ?? 0,
          partnerFaced: faced.get(event.nonStriker) ?? 0, boundaryStreak: streaks.get(event.batter) ?? 0,
          recentWickets: wicketsAt.filter(at => balls - at < 6).length,
          requiredRate: chasing ? (frame.target - score) * runsFactor * 6 / Math.max(1, 120 - balls) : 0 };
        collect('ball', row, periodIds);
        if (isFaced) faced.set(event.batter, strikerFaced + 1);
        if (phase === 'powerplay' && !chasing) {
          firstPowerplayRuns += event.runs;
          firstPowerplayWickets += event.wickets.length;
        }
        if (event.legal) {
          balls++;
          bowled.set(event.bowler, bowlerDelivered + 1);
          streaks.set(event.batter, boundary(event) ? row.boundaryStreak + 1 : 0);
        }
        for (const wicket of event.wickets) wicketsAt.push(balls);
        score += event.runs;
      }
      assert.equal(score + (frame.postPenaltyRuns ?? 0), frame.runs, `${match.matchId} scorecard`);
      assert.equal(wicketsAt.length, frame.wickets, `${match.matchId} wickets`);
      legalBalls += balls;
    }
    const chaseTarget = match.innings[1].target;
    collect('match', { match, firstPowerplayRuns: Math.round(firstPowerplayRuns * runsFactor), firstPowerplayWickets,
      target: chaseTarget == null ? null : Math.round(chaseTarget * runsFactor) }, periodIds);
  }
  return { states, check: { matches: matches.length, legalBalls, firstRuns, firstWickets, chaseWins, ties,
    matchesPerSeason: Object.fromEntries([...seasons].sort()) } };
}

const compareMens = Boolean(values['mens-t20i']);
const iplMatches = readMatches(values.ipl);
const sim = sample(readMatches(values.simulated));
const oldIpl = sample(compareMens ? iplMatches.filter(match => Number(match.season) >= 2020) : iplMatches,
  compareMens ? undefined : existingPeriods);
const benchmark = JSON.parse(readFileSync(new URL('../src/t20-situation-benchmark.json', import.meta.url), 'utf8'));
const expected = benchmark.allSeasons.totals;
for (const key of ['matches', 'firstRuns', 'firstWickets', 'chaseWins', 'ties']) assert.equal(oldIpl.check[key], expected[key], key);
assert.deepEqual(oldIpl.check.matchesPerSeason, benchmark.matchesPerSeason);

function result(states, definition, period, runsFactor = 1) {
  const sample = states.get(`${definition.id}|${period}`);
  if (!sample?.n) return null;
  const adjustment = scoringMeasures.has(definition.measure) ? runsFactor : 1;
  return { value: Number((sample.sum * definition.measure.multiplier / sample.n * adjustment).toFixed(4)), n: sample.n };
}

function minimumSample(denominator) {
  return ['innings', 'decided matches', 'dismissals'].includes(denominator) ? 30 : 100;
}

function difference(simulated, observed) {
  return simulated && observed ? Number((simulated.value - observed.value).toFixed(4)) : null;
}

function writeCsv(records) {
  if (!values.csv) return;
  const content = records.map(row => row.map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
  writeFileSync(values.csv, content + '\r\n');
}

function categoryCounts(rows) {
  return Object.fromEntries([...new Set(rows.map(row => row.category))].map(name => [name, rows.filter(row => row.category === name).length]));
}

function writeExpandedComparison(ipl, mens, normalization, heldOutIpl) {
  const rows = [];
  const unmatched = [];
  const fixed = values['reference-scenarios']
    ? JSON.parse(readFileSync(values['reference-scenarios'], 'utf8')).rows.map(row => row.id) : null;
  const fixedIds = fixed ? new Set(fixed) : null;
  for (const definition of Object.values(definitions).flat()) {
    const { metric, unit, denominator } = definition.measure;
    const simulated = result(sim.states, definition, 'all');
    const observed = { ipl: result(ipl.states, definition, 'all'), mens: result(mens.states, definition, 'all', normalization?.factor) };
    for (const era of iplEras) observed[era.id] = result(ipl.states, definition, era.id);
    if (heldOutIpl) observed.holdoutIpl = result(heldOutIpl.states, definition, 'all');
    const minimum = minimumSample(denominator);
    const flag = sample => !sample ? 'none' : sample.n < minimum ? 'small' : 'adequate';
    if (normalization) observed.mensRaw = result(normalization.raw.states, definition, 'all');
    const gaps = Object.fromEntries(Object.entries(observed).map(([name, sample]) => [name, difference(simulated, sample)]));
    const flags = { model: flag(simulated), ...Object.fromEntries(Object.entries(observed).map(([name, sample]) => [name, flag(sample)])) };
    const row = { id: definition.id, category: definition.category, label: definition.label, metric, unit, denominator,
      simulated, observed, gaps, minimum, flags, note: definition.note };
    if (fixedIds ? fixedIds.has(definition.id) : simulated && result(oldIpl.states, definition, 'all')) rows.push(row);
    else unmatched.push(row);
  }
  assert.equal(rows.length, 165, 'Expected the same 165 scenarios as the prior IPL report.');
  if (fixed) assert.deepEqual(rows.map(row => row.id), fixed, 'Scenario IDs and order must match the reference report.');
  const categories = categoryCounts(rows);
  const eraSamples = iplEras.map(era => ({ ...era, matches: Object.entries(ipl.check.matchesPerSeason)
    .filter(([season]) => eraContains(era, Number(season))).reduce((count, [, seasonMatches]) => count + seasonMatches, 0) }));
  if (eraSamples.length) {
    assert(eraSamples.every(era => era.matches > 0), 'Each IPL era needs match data.');
    assert.equal(eraSamples.reduce((count, era) => count + era.matches, 0), ipl.check.matches);
  }
  const report = { meta: {
    model: values.model, simMatches: sim.check.matches, iplMatches: ipl.check.matches, mensMatches: mens.check.matches,
    scenarioCount: rows.length, categories, firstYear: 2015, lastYear: 2026, priorIplMatches: oldIpl.check.matches,
    iplSample: ipl.check, mensT20iSample: mens.check, simulationSample: sim.check,
    ...(eraSamples.length && { iplEras: eraSamples }),
    ...(heldOutIpl && { heldOutIplSample: heldOutIpl.check }),
    referenceSources: { ipl: benchmark.sourceUrl, mens: 'https://cricsheet.org/downloads/t20s_json.zip' },
    scope: 'The same 165 scenarios, comparing copied Tier 4 simulated matches to separate full-length IPL and men’s T20I match cohorts. Gaps are model minus the named cohort. The original powerplay and match-phase definitions use legal balls. Sample flags use the metric denominator.',
    ...(normalization && {
      mensRunsFactor: normalization.factor,
      normalization: 'IPL average first-innings score divided by men’s T20I average first-innings score, pooled for 2015–26. The factor scales innings scores, team run rates, batting strike rates, scoreboard states and required run rates in men’s T20Is. Powerplay score and target bands use rounded adjusted totals, and required run rates use unrounded values. Actual delivery categories, extra counts, dismissals, and match outcomes are retained.',
    }),
  }, rows, unmatched };
  writeFileSync(values.report, JSON.stringify(report, null, 2) + '\n');
  const cohortHeaders = label => [label, `${label} n`, `model minus ${label}`, `${label} support`];
  const header = ['id', 'category', 'scenario', 'metric', 'unit', 'sample unit', 'model', 'model n', 'model support',
    'IPL 2015–26', 'IPL n', 'model minus IPL', 'IPL support', ...iplEras.flatMap(era => cohortHeaders(era.label)),
    ...(heldOutIpl ? cohortHeaders('held-out IPL') : []), ...(normalization
      ? [...cohortHeaders('men’s T20I normalized'), ...cohortHeaders('men’s T20I raw')]
      : ['men’s T20I 2015–26', 'men’s T20I n', 'model minus men’s T20I', 'men’s T20I support']), 'minimum n'];
  const cohortCells = (row, name) => [row.observed[name]?.value, row.observed[name]?.n ?? 0, row.gaps[name], row.flags[name]];
  writeCsv([header, ...rows.map(row => [row.id, row.category, row.label, row.metric, row.unit, row.denominator,
    row.simulated?.value, row.simulated?.n ?? 0, row.flags.model,
    row.observed.ipl?.value, row.observed.ipl?.n ?? 0, row.gaps.ipl, row.flags.ipl,
    ...iplEras.flatMap(era => cohortCells(row, era.id)),
    ...(heldOutIpl ? cohortCells(row, 'holdoutIpl') : []),
    ...cohortCells(row, 'mens'), ...(normalization ? cohortCells(row, 'mensRaw') : []), row.minimum])]);
  console.log(JSON.stringify({ scenarios: rows.length, smallSampleRows: rows.filter(row => ['model', 'ipl', 'mens']
    .some(name => row.flags[name] === 'small')).length,
    unmatched: unmatched.length, categories, ipl: ipl.check.matches, mensT20i: mens.check.matches, simulated: sim.check.matches }));
}

function writeLegacyComparison(ipl) {
  const unmatched = [];
  const rows = Object.values(definitions).flat().flatMap(definition => {
    const simulated = result(sim.states, definition, 'all');
    const observed = Object.fromEntries(periods.map(({ id }) => [id, result(ipl.states, definition, id)]));
    const { metric, unit, denominator } = definition.measure;
    if (!simulated || !observed.all) {
      unmatched.push({ id: definition.id, category: definition.category, label: definition.label, metric, unit, denominator,
        simulated, observed: observed.all });
      return [];
    }
    const minimum = minimumSample(denominator);
    return [{ id: definition.id, category: definition.category, label: definition.label, metric, unit, denominator, simulated, observed,
      minimum, sampleFlag: Math.min(simulated.n, observed.all.n) < minimum ? 'small sample' : null, note: definition.note }];
  });
  assert(rows.length >= 100, 'At least 100 scenarios require nonempty observations on both sides.');
  const categories = categoryCounts(rows);
  const report = { meta: { model: values.model, simMatches: sim.check.matches, iplMatches: ipl.check.matches, scenarioCount: rows.length,
    periods, categories, referenceSource: benchmark.sourceUrl, potentialScenarios: Object.values(definitions).flat().length,
    iplSample: ipl.check, simulationSample: sim.check,
    scope: 'Descriptive comparison of complete simulated matches with comparable IPL regulation matches. Signed gaps are model minus IPL. Fictional squads are compared by observed role and match situation. IPL player ratings, shot intent, field placement and dropped-chance denominators are unavailable in the scorecards.' }, rows, unmatched };
  writeFileSync(values.report, JSON.stringify(report, null, 2) + '\n');
  if (values.csv) {
    const header = ['id', 'category', 'scenario', 'metric', 'unit', 'sample unit', 'IPL period', 'model', 'IPL', 'model minus IPL', 'model sample', 'IPL sample', 'support'];
    const records = rows.flatMap(row => periods.map(({ id, label }) => {
      const observed = row.observed[id];
      return [row.id, row.category, row.label, row.metric, row.unit, row.denominator, label, row.simulated.value, observed?.value,
        difference(row.simulated, observed), row.simulated.n, observed?.n,
        !observed ? 'no IPL observations' : Math.min(row.simulated.n, observed.n) < row.minimum ? 'small sample' : ''];
    }));
    writeCsv([header, ...records]);
  }
  console.log(JSON.stringify({ scenarios: rows.length, supported: rows.filter(row => !row.sampleFlag).length, categories,
    ipl: ipl.check.matches, simulated: sim.check.matches }));
}

if (compareMens) {
  const ipl = sample(iplMatches, iplEras.length ? iplEraPeriods : undefined);
  let heldOutIpl;
  if (values['ipl-holdout-ids']) {
    const { matchIds } = JSON.parse(readFileSync(values['ipl-holdout-ids'], 'utf8'));
    const ids = new Set(matchIds.map(String));
    const heldOutMatches = iplMatches.filter(match => ids.has(String(match.matchId)));
    assert(ids.size > 0 && ids.size === matchIds.length && ids.size === heldOutMatches.length, 'Expected unique IPL match IDs from this archive.');
    heldOutIpl = sample(heldOutMatches);
  }
  const mensMatches = readMatches(values['mens-t20i']);
  const mens = sample(mensMatches);
  if (values['normalize-mens-runs']) {
    const factor = (ipl.check.firstRuns / ipl.check.matches) / (mens.check.firstRuns / mens.check.matches);
    assert(Number.isFinite(factor) && factor > 0, 'Expected a positive men’s T20I scoring factor.');
    writeExpandedComparison(ipl, sample(mensMatches, undefined, factor), { factor, raw: mens }, heldOutIpl);
  } else writeExpandedComparison(ipl, mens, undefined, heldOutIpl);
} else {
  writeLegacyComparison(oldIpl);
}
