import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { createCatBoostEvaluator, features, fillFeatures, outcomes } from './t20-catboost-runtime.mjs';

const engineHash = 'd4cce8b3c1167a6b4cdb65596ccceb6bdbc988523380d9d3939999f875010789';
const matchupsHash = 'ba91a0ab4384e71c7a74c6df902c1e37431db531c3aa4684673c732f0922087a';
const seedBase = 22619145;
const seedStep = 7389;
const baselineRepetitions = 24;
const learnedShare = .5;
const maxResolverDraws = 512;

const { values } = parseArgs({ options: {
  model: { type: 'string' }, label: { type: 'string' }, engine: { type: 'string' }, matchups: { type: 'string' },
  output: { type: 'string' }, temperature: { type: 'string', default: '1' },
  season: { type: 'string', default: '2025' }, repetitions: { type: 'string', default: '24' },
} });
assert(values.model && values.label, 'Supply --model <CatBoost JSON> and --label <name>.');
const temperature = Number(values.temperature);
const season = Number(values.season);
const repetitions = Number(values.repetitions);
assert(Number.isInteger(season) && Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= baselineRepetitions);
const enginePath = resolve(values.engine ?? join(process.env.LOCALAPPDATA, 'Creasecraft', 'founding-demo',
  'learned-v21-20261226-080652-218', 'engine.js'));
const matchupPath = resolve(values.matchups ?? join(tmpdir(), 'creasecraft-tier4-match-options.json'));
const outputDirectory = values.output ? resolve(values.output) : join(tmpdir(), 'creasecraft-catboost-tier4-v1');
assert(/^[a-z0-9-]+$/.test(values.label), 'Use a lower-case filename label.');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

const [engineBytes, matchupBytes, modelBytes] = await Promise.all([
  readFile(enginePath), readFile(matchupPath), readFile(values.model),
]);
assert.equal(hash(engineBytes), engineHash, 'Expected the original frozen v2.1 comparison engine.');
assert.equal(hash(matchupBytes), matchupsHash, 'Expected the original copied Tier 4 matchups.');
const predict = createCatBoostEvaluator(JSON.parse(modelBytes), temperature);
const inputs = new Float32Array(features.length);
const integration = {
  eligible: 0, learnedDraws: 0, resolverDraws: 0, fallbacks: 0, fallbacksByOutcome: {},
};

function chooseOutcome(state, random) {
  integration.eligible++;
  if (random() >= learnedShare) return -1;
  integration.learnedDraws++;
  const maxRunningRuns = state.target === null ? 3 : Math.min(3, state.target - state.runs);
  const probabilities = predict(fillFeatures(inputs, state, true, season), maxRunningRuns);
  let remaining = random();
  for (const [index, probability] of probabilities.entries()) {
    remaining -= probability;
    if (remaining < 0) return index;
  }
  return outcomes.length - 1;
}

chooseOutcome.draw = () => integration.resolverDraws++;
chooseOutcome.fallback = index => {
  integration.fallbacks++;
  const label = outcomes[index];
  integration.fallbacksByOutcome[label] = (integration.fallbacksByOutcome[label] ?? 0) + 1;
};

// Compile a verified, research-only copy in memory. No deployed engine file is modified.
const source = engineBytes.toString('utf8');
const startAnchor = '    if (!learned || !t20_learned_v1_model_js_1.t20LearnedV1 || !situation';
const endAnchor = '\n}\n/** A repeatable, conditional legal-ball forecast';
const start = source.indexOf(startAnchor);
const end = source.indexOf(endAnchor, start);
assert(start >= 0 && end > start && source.indexOf(startAnchor, start + 1) === -1);
const replacement = [
  '    if (!learned || !situation || !legal || innings.freeHit || cleanT20Outcome(first) < 0) return first;',
  '    const selected = chooseOutcome(situation, () => random(match));',
  '    if (selected < 0 || cleanT20Outcome(first) === selected) return first;',
  '    for (let attempt = 0; attempt < maxResolverDraws; attempt++) {',
  '      chooseOutcome.draw();',
  '      const candidate = resolveContact(weightedChoice(match, base, contactShifts), { wides: 0, noBalls: 0, byes: 0, legByes: 0 });',
  '      if (cleanT20Outcome(candidate) === selected) return candidate;',
  '    }',
  '    chooseOutcome.fallback(selected);',
  '    return first;',
].join('\n');
const sandboxModule = { exports: {} };
new Function('module', 'globalThis', 'chooseOutcome', 'maxResolverDraws', source.slice(0, start) + replacement + source.slice(end))(
  sandboxModule, {}, chooseOutcome, maxResolverDraws,
);
const engine = sandboxModule.exports;
const matchups = JSON.parse(matchupBytes);
assert.equal(matchups.length, 56);

function neutralDelivery(event, nonStriker) {
  const { wides, noBalls, byes, legByes } = event.extras;
  assert.equal(event.runs, event.batRuns + wides + noBalls + byes + legByes);
  assert.equal(event.legal, wides === 0 && noBalls === 0);
  const wickets = [];
  if (event.kind === 'wicket') {
    const fielder = event.fielderId === undefined ? undefined : String(event.fielderId);
    const kind = event.dismissal === 'caught' && fielder === String(event.bowlerId) ? 'caught and bowled' : event.dismissal;
    assert.ok(['caught', 'caught and bowled', 'bowled', 'lbw', 'stumped', 'run out'].includes(kind));
    wickets.push({
      kind, batter: String(event.dismissedPlayerId),
      ...(fielder === undefined ? {} : { fielder, fielders: [fielder] }),
    });
  }
  return {
    batter: String(event.batterId), nonStriker: String(nonStriker), bowler: String(event.bowlerId),
    legal: event.legal, batRuns: event.batRuns, runs: event.runs,
    wide: wides, noBall: noBalls, byes, legByes, nonBoundary: false, wickets,
  };
}

function checkedInnings(innings, events) {
  const battingOrder = innings.batting.map(row => String(row.id));
  const battingStats = new Map(battingOrder.map(id => [id, { runs: 0, balls: 0 }]));
  const bowlingStats = new Map(innings.bowling.map(row => [String(row.id), { runs: 0, balls: 0, wickets: 0 }]));
  let runs = 0;
  let wickets = 0;
  let balls = 0;
  for (const event of events) {
    assert.ok(battingStats.has(event.nonStriker) && event.nonStriker !== event.batter);
    const batter = battingStats.get(event.batter);
    const bowler = bowlingStats.get(event.bowler);
    batter.runs += event.batRuns;
    batter.balls += Number(event.legal || (event.noBall > 0 && event.batRuns > 0));
    bowler.runs += event.runs - event.byes - event.legByes;
    bowler.balls += Number(event.legal);
    bowler.wickets += event.wickets.filter(wicket => wicket.kind !== 'run out').length;
    runs += event.runs;
    balls += Number(event.legal);
    wickets += event.wickets.length;
  }
  assert.deepEqual([runs, balls, wickets], [innings.runs, innings.balls, innings.wickets]);
  for (const line of innings.batting) assert.deepEqual(battingStats.get(String(line.id)), { runs: line.runs, balls: line.balls });
  for (const line of innings.bowling) {
    assert.deepEqual(bowlingStats.get(String(line.id)), { runs: line.runs, balls: line.balls, wickets: line.wickets });
  }
  return {
    team: String(innings.teamId), opposition: String(innings.bowlingTeamId), runs, wickets,
    target: innings.target, battingOrder, events,
  };
}

const matches = [];
for (const [matchupIndex, matchup] of matchups.entries()) {
  for (let repetition = 0; repetition < repetitions; repetition++) {
    const sequence = matchupIndex * baselineRepetitions + repetition + 1;
    const seed = seedBase + seedStep * sequence;
    const match = engine.createMatch({ ...matchup, format: 'T20', engineVersion: 'v2', t20Calibration: 't20-learned-v2.1', seed });
    const deliveries = [[], []];
    while (match.status === 'live') {
      const inning = match.innings[match.inningsIndex];
      const nonStriker = inning.batting[inning.nonStriker].id;
      const next = engine.playBall(match, true);
      assert.ok(next);
      deliveries[next.inningsIndex].push(neutralDelivery(next, nonStriker));
    }
    const innings = match.innings.map((frame, index) => checkedInnings(frame, deliveries[index]));
    assert.equal(innings.length, 2);
    const [first, chase] = innings;
    assert.equal(chase.target, first.runs + 1);
    const firstWon = match.result.winnerId === null ? null : String(match.result.winnerId) === first.team;
    assert.equal(firstWon, first.runs === chase.runs ? null : first.runs > chase.runs);
    matches.push({ season: 'simulated-catboost-' + values.label, matchId: 'sim-v2.1-' + String(sequence).padStart(4, '0'),
      firstWon, innings });
  }
}

const totals = {
  matches: matches.length, innings: matches.length * 2, events: 0, legalBalls: 0,
  firstRuns: 0, chaseRuns: 0, firstWickets: 0, chaseWickets: 0, firstEightPlus: 0, chaseEightPlus: 0,
  firstAllOut: 0, chaseAllOut: 0, firstWins: 0, chaseWins: 0, ties: 0,
};
for (const match of matches) {
  const [first, chase] = match.innings;
  totals.firstRuns += first.runs;
  totals.chaseRuns += chase.runs;
  totals.firstWickets += first.wickets;
  totals.chaseWickets += chase.wickets;
  totals.firstEightPlus += Number(first.wickets >= 8);
  totals.chaseEightPlus += Number(chase.wickets >= 8);
  totals.firstAllOut += Number(first.wickets === 10);
  totals.chaseAllOut += Number(chase.wickets === 10);
  totals.firstWins += Number(match.firstWon === true);
  totals.chaseWins += Number(match.firstWon === false);
  totals.ties += Number(match.firstWon === null);
  for (const innings of match.innings) {
    totals.events += innings.events.length;
    totals.legalBalls += innings.events.filter(event => event.legal).length;
  }
}
await mkdir(outputDirectory, { recursive: true });
const exportPath = join(outputDirectory, 'tier4-catboost-' + values.label + '-matches.json.gz');
const manifestPath = exportPath.replace(/\.json\.gz$/, '.manifest.json');
const compressed = gzipSync(JSON.stringify(matches), { level: 6 });
await writeFile(exportPath, compressed, { flag: 'wx' });
const manifest = {
  exportPath, manifestPath, label: values.label, modelSha256: hash(modelBytes), engineSha256: engineHash,
  matchupsSha256: matchupsHash, gzipSha256: hash(compressed), temperature, era: { isIpl: true, season },
  seedDesign: { seedBase, seedStep, repetitions, matchups: matchups.length }, learnedShare, maxResolverDraws,
  totals, integration, validatedScorecards: true, offline: true,
};
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(manifest, null, 2));
