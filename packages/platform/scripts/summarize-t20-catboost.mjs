import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

const previousGroups = [
  ['baseline', 'v2.1'], ['ipl-only', 'CatBoost IPL-only'], ['pooled', 'CatBoost IPL + men’s T20I'],
];
const weightedGroups = [
  ['baseline', 'v2.1'], ['weighted-0', 'CatBoost 0% T20I'], ['weighted-10', 'CatBoost 10% T20I'],
  ['weighted-20', 'CatBoost 20% T20I'],
];
const groupInputs = groups => groups.flatMap(([key]) => [`${key}-scenarios`, `${key}-matches`]);
const commonInputs = ['ipl', 'mens-t20i', 'report', 'csv'];
const allowedInputs = [...new Set([...groupInputs(previousGroups), ...groupInputs(weightedGroups), ...commonInputs,
  'ipl-holdout-ids', 'match-gaps-csv'])];
const { values } = parseArgs({ options: Object.fromEntries(allowedInputs.map(key => [key, { type: 'string' }])) });
const groups = values['weighted-0-scenarios'] ? weightedGroups : previousGroups;
const required = [...groupInputs(groups), ...commonInputs];
for (const key of required) assert(values[key], `Supply --${key}`);

function readJson(path) {
  const buffer = readFileSync(path);
  return JSON.parse((path.endsWith('.gz') ? gunzipSync(buffer) : buffer).toString('utf8'));
}

function writeCsv(path, header, rows) {
  const csv = [header, ...rows].map(row => row.map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n');
  writeFileSync(path, csv + '\r\n');
}

function round(value) {
  return Number(value.toFixed(4));
}

function metric(sum, n) {
  return { value: round(sum / n), n };
}

function percentile(sorted, p) {
  const rank = (sorted.length - 1) * p;
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return round(sorted[lo] + (rank - lo) * (sorted[hi] - sorted[lo]));
}

function inningsSummary(matches, index, runFactor) {
  const innings = matches.map(match => match.innings[index]);
  const scores = innings.map(row => row.runs * runFactor).sort((a, b) => a - b);
  const wickets = innings.reduce((sum, row) => sum + row.wickets, 0);
  const lostAtLeastEight = innings.filter(row => row.wickets >= 8).length;
  const allOuts = innings.filter(row => row.wickets === 10).length;
  return {
    averageScore: metric(scores.reduce((sum, score) => sum + score, 0), scores.length),
    scoreP10: percentile(scores, .1), scoreP50: percentile(scores, .5), scoreP90: percentile(scores, .9),
    averageWickets: metric(wickets, innings.length),
    eightPlusWicketsPct: metric(100 * lostAtLeastEight, innings.length),
    allOutPct: metric(100 * allOuts, innings.length),
    eightPlusWickets: lostAtLeastEight, allOuts,
  };
}

function matchSummary(matches, runFactor = 1) {
  const firstWins = matches.filter(match => match.firstWon === true).length;
  const chaseWins = matches.filter(match => match.firstWon === false).length;
  return {
    matches: matches.length, firstWins, chaseWins, regulationTies: matches.length - firstWins - chaseWins,
    chaseWinPct: metric(100 * chaseWins, firstWins + chaseWins),
    firstInnings: inningsSummary(matches, 0, runFactor), chase: inningsSummary(matches, 1, runFactor),
  };
}

const references = groups.map(([key]) => readJson(values[`${key}-scenarios`]));
const eras = references[0].meta.iplEras ?? [];
const mensRunsFactor = references[0].meta.mensRunsFactor;
const normalizeMens = mensRunsFactor !== undefined;
if (normalizeMens) assert(Number.isFinite(mensRunsFactor) && mensRunsFactor > 0, 'Expected a positive men’s T20I run factor.');
const mensScenarioKey = normalizeMens ? 'mensT20iNormalized' : 'mensT20i';
const mensMatchKey = normalizeMens ? 'mensT20iNormalized' : 'mensT20i2015To2026';
const mensLabel = normalizeMens ? 'normalized men’s T20I' : 'men’s T20I';
const mensFullLabel = `${mensLabel} 2015–26`;
const holdout = values['ipl-holdout-ids'] ? readJson(values['ipl-holdout-ids']) : null;
const holdoutIds = holdout ? new Set(holdout.matchIds.map(String)) : null;
if (holdout) assert(holdoutIds.size && holdoutIds.size === holdout.matchIds.length, 'Expected unique held-out IPL IDs.');
const scenarioCohorts = [
  { id: 'ipl', summaryKey: 'ipl', label: 'IPL 2015–26', shortLabel: 'IPL' },
  ...eras.map(({ id, label }) => ({ id, summaryKey: id, label, shortLabel: label })),
  { id: 'mens', summaryKey: mensScenarioKey, label: mensFullLabel, shortLabel: mensLabel },
  ...(holdout ? [{ id: 'holdoutIpl', summaryKey: 'heldOutIpl', label: 'held-out IPL', shortLabel: 'held-out IPL' }] : []),
];
assert.equal(references[0].rows.length, 165);
for (const report of references) {
  assert.deepEqual(report.rows.map(row => row.id), references[0].rows.map(row => row.id));
  assert.equal(report.meta.iplMatches, 758);
  assert.equal(report.meta.mensMatches, 3027);
  assert.deepEqual(report.meta.iplEras ?? [], eras);
  assert.equal(report.meta.mensRunsFactor, mensRunsFactor, 'Expected all models to use the same men’s T20I normalization.');
  if (holdout) {
    assert.equal(report.meta.heldOutIplSample.matches, holdoutIds.size);
    assert.deepEqual(report.meta.heldOutIplSample, references[0].meta.heldOutIplSample);
  }
}
const ignored = references[0].rows.find(row => row.id === 'match-1');
assert.equal(ignored.label, 'Powerplay under 40 runs · no wickets down');

const scenarioRows = references[0].rows.flatMap((reference, index) => {
  if (reference.id === ignored.id) return [];
  const observed = reference.observed;
  const { id, category, label, metric, unit, denominator, minimum } = reference;
  const variants = Object.fromEntries(groups.map(([key], series) => {
    const row = references[series].rows[index];
    assert.deepEqual(row.observed, observed, `${row.id} historical cohort must match`);
    return [key, { ...row.simulated, support: row.flags.model, gaps: row.gaps }];
  }));
  const support = key => observed[key]?.n >= minimum ? 'adequate' : observed[key]?.n ? 'small' : 'none';
  const together = key => observed[key]?.n >= minimum && Object.values(variants).every(sample => sample.n >= minimum);
  return [{
    id, category, label, metric, unit, denominator, minimum, observed, variants,
    support: Object.fromEntries(scenarioCohorts.map(({ id }) => [id, support(id)])),
    commonSupport: Object.fromEntries(scenarioCohorts.map(({ id }) => [id, together(id)])),
  }];
});
assert.equal(scenarioRows.length, 164);

function countGaps(candidate, cohort) {
  const count = { eligible: 0, closer: 0, farther: 0, tied: 0 };
  for (const row of scenarioRows) {
    if (!row.commonSupport[cohort]) continue;
    const delta = round(Math.abs(row.variants[candidate].gaps[cohort]) - Math.abs(row.variants.baseline.gaps[cohort]));
    count.eligible++;
    if (delta < 0) count.closer++;
    else if (delta > 0) count.farther++;
    else count.tied++;
  }
  return count;
}

const matchOutputs = groups.map(([key]) => readJson(values[`${key}-matches`]));
const fixtures = matches => matches.map(match => [match.matchId.match(/\d+$/)?.[0], ...match.innings.map(row => row.team)]);
const schedule = fixtures(matchOutputs[0]);
for (const matches of matchOutputs) {
  assert.equal(matches.length, 1344);
  assert.deepEqual(fixtures(matches), schedule, 'Expected paired fixtures, innings sides and simulation seeds');
}
const ipl = readJson(values.ipl);
const mens = readJson(values['mens-t20i']);
if (normalizeMens) {
  const firstInningsMean = matches => matches.reduce((sum, match) => sum + match.innings[0].runs, 0) / matches.length;
  assert.equal(mensRunsFactor, firstInningsMean(ipl) / firstInningsMean(mens), 'Expected the run factor from these match cohorts.');
}
const ipl2026 = ipl.filter(match => Number(match.season) === 2026);
const heldOutMatches = holdout ? ipl2026.filter(match => holdoutIds.has(String(match.matchId))) : [];
if (holdout) assert.equal(heldOutMatches.length, holdoutIds.size, 'The held-out IDs must all be in IPL 2026.');
const eraMatches = eras.map(era => {
  const matches = ipl.filter(match => Number(match.season) >= era.firstYear && Number(match.season) <= era.lastYear);
  assert.equal(matches.length, era.matches, `${era.label} match count`);
  return matches;
});
if (eras.length) {
  const partition = eraMatches.flat();
  assert.equal(partition.length, ipl.length, 'IPL eras must cover the full IPL sample');
  assert.equal(new Set(partition.map(match => match.matchId)).size, ipl.length, 'IPL eras must not overlap');
}
const fullMatches = {
  ...Object.fromEntries(groups.map(([key], index) => [key, matchSummary(matchOutputs[index])])),
  ipl2015To2026: matchSummary(ipl),
  ...Object.fromEntries(eras.map(({ id }, index) => [id, matchSummary(eraMatches[index])])),
  ipl2026: matchSummary(ipl2026), mensT20i2015To2026: matchSummary(mens),
  ...(normalizeMens && { [mensMatchKey]: matchSummary(mens, mensRunsFactor) }),
  ...(holdout && { heldOutIpl: matchSummary(heldOutMatches) }),
};
const summary = {
  scope: `${normalizeMens ? 'Raw IPL scoring and score-normalized men’s T20I. Men’s T20I scores are scaled while observed wickets and match results are preserved.' : 'Raw scoring.'} Each model runs the same Tier 4 fixtures and random seeds. Scenario counts compare absolute gaps to each reference using only rows that meet the existing threshold for every model and that reference.`,
  ...(normalizeMens && { mensRunsFactor }),
  ...(holdout && { holdout }),
  ...(eras.length > 0 && { iplEras: eras }),
  omitted: { id: ignored.id, scenario: ignored.label, reason: 'User excluded the sparse scenario.' },
  pairedScenarios: scenarioRows.length,
  extraScenariosWithoutBaselineOverlap: references[0].unmatched.length,
  scenarioBenchmarks: Object.fromEntries(groups.slice(1).map(([key]) => [key, Object.fromEntries(
    scenarioCohorts.map(({ id, summaryKey }) => [summaryKey, countGaps(key, id)]),
  )])),
  additionalSmallOrAbsent: scenarioRows.filter(row => !row.commonSupport.ipl || !row.commonSupport.mens)
    .map(row => ({ id: row.id, scenario: row.label, sampleUnit: row.denominator, minimum: row.minimum,
      ipl: row.observed.ipl?.n ?? 0, [mensScenarioKey]: row.observed.mens?.n ?? 0,
      variants: Object.fromEntries(groups.map(([key]) => [key, row.variants[key].n ?? 0])) })),
  fullMatches,
};

const header = ['id', 'category', 'scenario', 'metric', 'unit', 'sample unit', 'minimum n',
  ...scenarioCohorts.flatMap(({ label, shortLabel }) => [label, `${shortLabel} n`, `${shortLabel} support`]),
  ...groups.flatMap(([, label]) => [label, `${label} n`, `${label} support`,
    ...scenarioCohorts.map(({ shortLabel }) => `${label} minus ${shortLabel}`)])];
const records = scenarioRows.map(row => [row.id, row.category, row.label, row.metric, row.unit, row.denominator, row.minimum,
  ...scenarioCohorts.flatMap(({ id }) => [row.observed[id]?.value, row.observed[id]?.n ?? 0, row.support[id]]),
  ...groups.flatMap(([key]) => {
    const sample = row.variants[key];
    return [sample.value, sample.n ?? 0, sample.support, ...scenarioCohorts.map(({ id }) => sample.gaps[id])];
  })]);

function fullMatchMetrics(summary) {
  return [
    ...[['First innings', summary.firstInnings], ['Chase', summary.chase]].flatMap(([name, innings]) => [
      [name, 'Average score', 'runs', innings.averageScore],
      [name, 'Score 10th percentile', 'runs', { value: innings.scoreP10, n: summary.matches }],
      [name, 'Median score', 'runs', { value: innings.scoreP50, n: summary.matches }],
      [name, 'Score 90th percentile', 'runs', { value: innings.scoreP90, n: summary.matches }],
      [name, 'Average wickets', 'wickets', innings.averageWickets],
      [name, 'Eight or more wickets', 'pp', innings.eightPlusWicketsPct],
      [name, 'All-outs', 'pp', innings.allOutPct],
    ]),
    ['Match', 'Chase win rate', 'pp', summary.chaseWinPct],
  ];
}

if (values['match-gaps-csv']) {
  const benchmarks = [
    ['ipl2015To2026', 'IPL 2015–26'], ...eras.map(era => [era.id, era.label]),
    [mensMatchKey, mensFullLabel],
  ];
  const modelMetrics = groups.map(([key, label]) => [key, label, fullMatchMetrics(fullMatches[key])]);
  const comparisons = benchmarks.flatMap(([referenceKey, referenceLabel]) => {
    const reference = fullMatches[referenceKey];
    return fullMatchMetrics(reference).flatMap(([segment, metric, unit, observed], index) =>
      modelMetrics.map(([key, model, metrics]) => {
        const simulated = metrics[index][3];
        const gap = round(simulated.value - observed.value);
        return [referenceKey, referenceLabel, reference.matches, key, model, fullMatches[key].matches,
          segment, metric, unit === 'pp' ? '%' : unit, unit, segment === 'Match' ? 'decided matches' : 'innings',
          observed.value, observed.n, simulated.value, simulated.n, gap, Math.abs(gap)];
      }));
  });
  writeCsv(values['match-gaps-csv'], ['benchmark id', 'benchmark', 'benchmark matches', 'model id', 'model', 'Tier 4 matches',
    'segment', 'metric', 'value unit', 'gap unit', 'sample unit', 'observed', 'observed n', 'simulated', 'simulated n', 'signed gap',
    'absolute gap'], comparisons);
}

writeFileSync(values.report, JSON.stringify(summary, null, 2) + '\n');
writeCsv(values.csv, header, records);
console.log(JSON.stringify({ pairedScenarios: summary.pairedScenarios, scenarioBenchmarks: summary.scenarioBenchmarks,
  additionalSmallOrAbsent: summary.additionalSmallOrAbsent.length }));
