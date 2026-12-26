// Reproduce both T20 profiles in memory under identical pairings and seeds.
// Observed match data is used for reporting. Only fixture options are passed to the engine.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  engine: { type: "string" },
  candidate: { type: "string", default: "t20-situational-v1" },
  "candidate-era-weight": { type: "string" },
  legacy: { type: "string", default: "ipl-2023-25-v2" },
  worlds: { type: "string", default: "6" },
  repetitions: { type: "string", default: "2" },
  "seed-base": { type: "string", default: "2417824" },
  matchups: { type: "string" },
  benchmark: { type: "string" },
  group: { type: "string", multiple: true },
  "verify-chase-tail-only": { type: "boolean", default: false },
} });
const benchmark = JSON.parse(readFileSync(values.benchmark
  ? resolve(values.benchmark) : new URL("../src/t20-situation-benchmark.json", import.meta.url), "utf8"));
const candidateEraWeight = values["candidate-era-weight"] === undefined ? undefined : Number(values["candidate-era-weight"]);
if (candidateEraWeight !== undefined && (!values["candidate-era-weight"].trim() || !Number.isFinite(candidateEraWeight)
  || candidateEraWeight < 0 || candidateEraWeight > 1)) throw new Error("Choose a candidate era weight between zero and one.");
const {
  inningsBalls, powerplayBalls, deathStart, earlyWicketWindow, freshLimit, setMinimum,
} = benchmark.thresholds;
const load = createRequire(import.meta.url);
const engine = load(values.engine ? resolve(values.engine) : "../../../engine.js");
globalThis.CricketEngine = engine;
load("../../../career.js");
const career = globalThis.CricketCareer;

function positiveCount(text, name) {
  const count = Number(text);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Choose a positive integer for " + name + ".");
  return count;
}

function batterState(faced) {
  if (faced <= freshLimit) return "fresh";
  return faced >= setMinimum ? "set" : "building";
}

function* situationGroups(innings, balls, wickets, sinceWicket, openingPair, striker, partner, runsNeeded) {
  const phase = balls < powerplayBalls ? "powerplay" : balls < deathStart ? "middle" : "death";
  const prefix = innings + "." + phase;
  yield prefix + ".all";
  if (phase === "powerplay") {
    if (!wickets) yield prefix + ".no-loss";
    else if (sinceWicket < earlyWicketWindow) yield prefix + (wickets === 1 ? ".after-first-loss" : ".after-multiple-losses");
    else yield prefix + ".outside-recovery-window";
  }
  if (phase === "middle") {
    const pairing = openingPair ? ".opening-pair" : ".replacement-pair";
    const settled = striker === "set" && partner === "set" ? ".both-set" : ".at-least-one-not-set";
    yield prefix + pairing + settled;
  }
  if (phase === "death") {
    yield prefix + "." + striker;
    if (striker !== "building") yield prefix + "." + striker + (partner === "set" ? ".partner-set" : ".partner-not-set");
  }
  const left = inningsBalls - balls;
  if (runsNeeded > 0 && left > 0 && left <= 12) {
    const rate = 6 * runsNeeded;
    const pressure = rate <= 9 * left ? "at-most-9" : rate <= 12 * left ? "9-to-12" : "above-12";
    yield "chase.last-12." + pressure + ".all";
    yield "chase.last-12." + pressure + "." + striker;
  }
}

function tally(groups, fields, stats) {
  for (const key of fields) {
    const row = groups[key] ??= Array(benchmark.columns.length).fill(0);
    stats.forEach((value, index) => { row[index] += value; });
  }
}

function* settledGroups(innings, balls) {
  if (balls >= powerplayBalls && balls < deathStart) yield innings + ".middle.set-striker";
  if (balls >= deathStart) yield innings + ".death.set-striker";
  if (balls >= deathStart - 12 && balls < deathStart) yield innings + ".pre15.set-striker";
  if (balls >= deathStart && balls < deathStart + 12) yield innings + ".post15.set-striker";
  if (balls >= deathStart + 12 && balls < inningsBalls - 6) yield innings + ".post17.set-striker";
  if (balls >= inningsBalls - 6) yield innings + ".final-over.set-striker";
}

function sixLegalBalls(rows) {
  const window = [];
  let legal = 0;
  for (const row of rows) {
    window.push(row);
    legal += row.stats[0];
    if (legal === earlyWicketWindow) return window;
  }
  return null;
}

function recordFirstWicketWindow(groups, rows, innings) {
  const wicket = rows.findIndex(row => row.stats[7] > 0);
  if (wicket < 0 || rows[wicket].balls >= powerplayBalls) return;
  const before = sixLegalBalls(rows.slice(0, wicket).reverse());
  const after = sixLegalBalls(rows.slice(wicket + 1));
  if (!before || !after || after.at(-1).balls >= powerplayBalls) return;
  const kind = after.some(row => row.stats[7] > 0) ? "repeat" : "no-repeat";
  for (const [side, window] of [["before", before], ["after", after]]) {
    const prefix = innings + ".powerplay.first-wicket-window." + side;
    for (const row of window) tally(groups, [prefix + ".all", prefix + "." + kind], row.stats);
  }
}

function recordInnings(groups, innings) {
  const opening = innings.batting.slice(0, 2).map(player => player.id);
  const active = new Set(opening);
  const faced = new Map();
  let replacement = 2;
  let previousWickets = 0;
  let previousWicketBall = 0;
  let powerplayWickets = 0;
  const rows = [];
  const name = innings.target === null ? "first" : "chase";
  for (const event of innings.events) {
    const { batterId, batRuns, extras, legal, runs } = event;
    if (!active.has(batterId)) throw new Error("The innings event sequence does not agree with its batting order.");
    const partner = [...active].find(id => id !== batterId);
    const balls = event.balls - Number(legal);
    const lost = event.wickets - previousWickets;
    const atOpeningPair = active.size === 2 && opening.every(id => active.has(id));
    const required = name === "chase" ? innings.target - (event.score - runs) : 0;
    const stats = [
      Number(legal), runs, batRuns, Number(legal && !runs), Number(legal && batRuns === 1),
      Number(batRuns === 4), Number(batRuns === 6), lost,
    ];
    assert(Number.isFinite(batRuns), "The comparison requires weighted T20 delivery events.");
    const striker = batterState(faced.get(batterId) ?? 0);
    tally(groups, situationGroups(name, balls, previousWickets, balls - previousWicketBall,
      atOpeningPair, striker, batterState(faced.get(partner) ?? 0), required), stats);
    const windowStats = [...stats];
    if (!legal) windowStats[5] = windowStats[6] = 0;
    if (striker === "set") tally(groups, settledGroups(name, balls), windowStats);
    if (balls < powerplayBalls) powerplayWickets += lost;
    rows.push({ balls, stats: windowStats });

    if (legal || (extras.noBalls && batRuns > 0)) faced.set(batterId, 1 + (faced.get(batterId) ?? 0));
    if (lost) {
      previousWickets = event.wickets;
      previousWicketBall = event.balls;
      active.delete(event.dismissedPlayerId ?? batterId);
      if (innings.batting[replacement]) active.add(innings.batting[replacement++].id);
    }
  }
  recordFirstWicketWindow(groups, rows, name);
  return powerplayWickets;
}

function emptyResult() {
  return {
    totals: { matches: 0, firstRuns: 0, firstWickets: 0, firstEightPlus: 0, firstAllOuts: 0, chaseWins: 0, ties: 0,
      chaseEightPlus: 0, chaseNinePlus: 0, chaseAllOuts: 0, chaseRuns: 0, chaseWickets: 0, firstScores: [], chaseScores: [],
      firstPowerplayWickets: Object.fromEntries(["0", "1", "2+"].map(key => [key, { matches: 0, firstWins: 0, chaseWins: 0, ties: 0 }])) },
    groups: Object.create(null),
  };
}

function summarize(result, match) {
  const [first, chase] = match.innings;
  const { totals, groups } = result;
  totals.matches += 1;
  totals.firstRuns += first.runs;
  totals.firstWickets += first.wickets;
  totals.firstEightPlus += Number(first.wickets >= 8);
  totals.firstAllOuts += Number(first.wickets === 10);
  totals.firstScores.push(first.runs);
  totals.chaseEightPlus += Number(chase.wickets >= 8);
  totals.chaseNinePlus += Number(chase.wickets >= 9);
  totals.chaseAllOuts += Number(chase.wickets === 10);
  totals.chaseRuns += chase.runs;
  totals.chaseScores.push(chase.runs);
  totals.chaseWickets += chase.wickets;
  totals.chaseWins += Number(match.result.winnerId === chase.teamId);
  totals.ties += Number(match.result.type === "tie");
  const powerplayWickets = recordInnings(groups, first);
  const powerplay = totals.firstPowerplayWickets[powerplayWickets >= 2 ? "2+" : String(powerplayWickets)];
  powerplay.matches += 1;
  powerplay.firstWins += Number(match.result.winnerId === first.teamId);
  powerplay.chaseWins += Number(match.result.winnerId === chase.teamId);
  powerplay.ties += Number(match.result.type === "tie");
  recordInnings(groups, chase);
}

function defaultXI(state, team) {
  const players = career.getLineup(state, team.id, "T20");
  return {
    id: team.id,
    name: team.name,
    battingIntent: "Balanced",
    players,
    bowlingOrder: players.slice().sort((first, second) => second.bowling - first.bowling).slice(0, 6).map(player => player.id),
  };
}

function readMatchups(path) {
  if (!path) return null;
  const options = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(options) || !options.length) throw new Error("--matchups must contain an array of match options.");
  for (const matchup of options) {
    if (!matchup?.home || !matchup?.away || (matchup.format !== undefined && matchup.format !== "T20")) {
      throw new Error("Each matchup must supply two sides for a T20 match.");
    }
  }
  return options;
}

function untilNinthWicket(innings) {
  const ninth = innings.events.findIndex(event => event.wickets === 9);
  return ninth === -1 ? innings.events : innings.events.slice(0, ninth + 1);
}

function run(worldCount, repetitions, matchups, seedBase) {
  const legacy = emptyResult();
  const candidate = emptyResult();
  let sequence = 0;
  function compareMatch(matchup) {
    const options = { ...matchup, format: "T20", engineVersion: "v2", seed: seedBase + 7389 * (++sequence) };
    const baseline = engine.createMatch({ ...options, t20Calibration: values.legacy });
    const revised = engine.createMatch({ ...options, t20Calibration: values.candidate, t20EraWeight: candidateEraWeight });
    assert.deepEqual(baseline.toss, revised.toss);
    assert.equal(baseline.innings[0].teamId, revised.innings[0].teamId);
    engine.simulate(baseline);
    engine.simulate(revised);
    if (values["verify-chase-tail-only"]) {
      assert.deepEqual(baseline.innings[0], revised.innings[0]);
      assert.deepEqual(untilNinthWicket(baseline.innings[1]), untilNinthWicket(revised.innings[1]));
    }
    summarize(legacy, baseline);
    summarize(candidate, revised);
  }

  if (matchups) {
    for (const matchup of matchups) {
      for (let run = 0; run < repetitions; run++) compareMatch(matchup);
    }
    return { legacy, candidate };
  }

  for (let world = 0; world < worldCount; world++) {
    const state = career.createCareer(17 + 271 * world, { founding: true, production: true });
    const teams = state.teams.map(team => defaultXI(state, team));
    for (const home of teams) {
      for (const away of teams) {
        if (home === away) continue;
        for (let run = 0; run < repetitions; run++) compareMatch({ home, away, pitch: "Balanced" });
      }
    }
  }
  return { legacy, candidate };
}

const round = value => Number(value.toFixed(3));

function scoreQuantiles(scores, innings) {
  if (!scores?.length) return {};
  const ordered = scores.slice().sort((left, right) => left - right);
  return Object.fromEntries([["P10", .10], ["Median", .50], ["P90", .90]].map(([name, share]) => {
    const index = share * (ordered.length - 1);
    const lower = Math.floor(index);
    const higher = Math.ceil(index);
    const value = ordered[lower] + (index - lower) * (ordered[higher] - ordered[lower]);
    return [innings + "Score" + name, round(value)];
  }));
}

function battingFirstWinRates(buckets) {
  if (!buckets) return {};
  return { firstPowerplayWickets: Object.fromEntries(Object.entries(buckets).map(([key, bucket]) => {
    const decided = bucket.matches - bucket.ties;
    return [key, { ...bucket, firstWinPct: decided ? round(100 * bucket.firstWins / decided) : null }];
  })) };
}

function overall({ matches, firstRuns, firstWickets, firstEightPlus, firstAllOuts, chaseWins, ties,
  chaseEightPlus, chaseNinePlus, chaseAllOuts, chaseRuns, chaseWickets, firstScores, chaseScores, firstPowerplayWickets }) {
  if (!matches) return null;
  const decidedMatches = matches - ties;
  return {
    matches,
    avgFirstRuns: round(firstRuns / matches),
    avgFirstWickets: round(firstWickets / matches),
    firstEightPlusPct: round(100 * firstEightPlus / matches),
    firstAllOutPct: round(100 * firstAllOuts / matches),
    ...scoreQuantiles(firstScores, "first"),
    ...scoreQuantiles(chaseScores, "chase"),
    ...(chaseAllOuts !== undefined && {
      chaseEightPlusPct: round(100 * chaseEightPlus / matches), chaseNinePlusPct: round(100 * chaseNinePlus / matches),
      chaseAllOutPct: round(100 * chaseAllOuts / matches), chaseAllOuts,
    }),
    ...(chaseRuns !== undefined && {
      avgChaseRuns: round(chaseRuns / matches), avgChaseWickets: round(chaseWickets / matches),
    }),
    ...battingFirstWinRates(firstPowerplayWickets),
    decidedChaseWinPct: decidedMatches ? round(100 * chaseWins / decidedMatches) : null,
    chaseWins, decidedMatches, ties,
  };
}

function rates(row) {
  if (!row?.[0]) return null;
  const [balls, totalRuns, , dots, singles, fours, sixes, wickets] = row;
  return {
    balls, runs: totalRuns, wickets, boundaries: fours + sixes, singles, dots,
    runsPerOver: Number((6 * totalRuns / balls).toFixed(3)),
    wicketsPer100: Number((100 * wickets / balls).toFixed(3)),
    boundariesPer100: Number((100 * (fours + sixes) / balls).toFixed(3)),
    dotsPer100: Number((100 * dots / balls).toFixed(3)),
    singlesPer100: Number((100 * singles / balls).toFixed(3)),
  };
}

const scenarioMetrics = ["runsPerOver", "wicketsPer100", "boundariesPer100", "dotsPer100", "singlesPer100"];
const matchMetrics = ["avgFirstRuns", "avgFirstWickets", "firstEightPlusPct", "firstAllOutPct", "firstScoreP10", "firstScoreMedian",
  "firstScoreP90", "avgChaseRuns", "avgChaseWickets", "chaseEightPlusPct", "chaseNinePlusPct", "chaseAllOutPct", "chaseScoreP10",
  "chaseScoreMedian", "chaseScoreP90", "decidedChaseWinPct"];

function difference(simulated, observed, metrics) {
  if (!simulated || !observed) return null;
  const diffs = Object.fromEntries(metrics.filter(key => Number.isFinite(simulated[key]) && Number.isFinite(observed[key]))
    .map(key => [key, round(simulated[key] - observed[key])]));
  if (simulated.firstPowerplayWickets && observed.firstPowerplayWickets) {
    diffs.firstWinPctByPowerplayWickets = Object.fromEntries(Object.entries(observed.firstPowerplayWickets).map(([key, row]) => {
      const simulatedRate = simulated.firstPowerplayWickets[key]?.firstWinPct;
      return [key, Number.isFinite(simulatedRate) && Number.isFinite(row.firstWinPct) ? round(simulatedRate - row.firstWinPct) : null];
    }));
  }
  return diffs;
}

function comparison(observed, legacy, candidate, metrics) {
  return { observed, legacyMinusObserved: difference(legacy, observed, metrics), candidateMinusObserved: difference(candidate, observed, metrics) };
}

function eachReference(blocks, compare) {
  return Object.fromEntries(Object.entries(blocks ?? {}).map(([name, block]) => [name, compare(block)]));
}

const worlds = positiveCount(values.worlds, "--worlds");
const repetitions = positiveCount(values.repetitions, "--repetitions");
const seedBase = positiveCount(values["seed-base"], "--seed-base");
const matchups = readMatchups(values.matchups);
const { legacy, candidate } = run(worlds, repetitions, matchups, seedBase);
const eras = Object.entries(benchmark.calibrationEras ?? {});
const holdoutGroups = Object.entries(benchmark.holdoutGroups ?? {}).filter(([, group]) => group.totals.matches > 0);
const primary = benchmark.allSeasons ?? benchmark.holdout;
const scenarioKeys = [...new Set([...Object.keys(primary.groups), ...Object.keys(legacy.groups), ...Object.keys(candidate.groups)])].sort();
const scenarios = scenarioKeys.filter(key => !values.group?.length || values.group.some(part => key.includes(part)))
  .map(key => {
    const legacyRate = rates(legacy.groups[key]);
    const candidateRate = rates(candidate.groups[key]);
    const compare = block => comparison(rates(block.groups[key]), legacyRate, candidateRate, scenarioMetrics);
    return {
      state: key, calibrationObserved: rates(benchmark.calibration.groups[key]), holdoutObserved: rates(benchmark.holdout.groups[key]),
      calibrationEraObserved: Object.fromEntries(eras.map(([era, block]) => [era, rates(block.groups[key])])),
      reference: compare(primary), byEra: eachReference(benchmark.benchmarkEras, compare), bySeason: eachReference(benchmark.bySeason, compare),
      legacy: legacyRate, candidate: candidateRate,
    };
  });
if (values.group?.length && !scenarios.length) throw new Error("No benchmark scenario matched the requested group filters.");
const legacyTotals = overall(legacy.totals);
const candidateTotals = overall(candidate.totals);
const compareOverall = block => comparison(overall(block.totals), legacyTotals, candidateTotals, matchMetrics);
const report = {
  versions: { legacy: values.legacy, candidate: values.candidate,
    ...(candidateEraWeight !== undefined && { candidateEraWeight }) },
  ...(values["verify-chase-tail-only"] && { exactFirstInningsAndChaseThroughNinthWicket: true }),
  design: matchups ? { matchups: matchups.length, repetitions, seedBase, pairings: "Provided match options" }
    : { worldSeeds: worlds, repetitions, seedBase, pairings: "Each ordered club pairing per world", pitch: "Balanced" },
  observed: {
    source: benchmark.source, sourceUrl: benchmark.sourceUrl, archiveSha256: benchmark.archiveSha256,
    filters: benchmark.filters,
    referenceSeasons: primary.seasons,
    referenceCoverage: { archivedMatches: primary.archivedMatches, comparableMatches: primary.totals.matches,
      archiveDateRange: primary.archiveDateRange, matchDateRange: primary.matchDateRange, dropReasons: primary.dropReasons },
    referenceEras: eachReference(benchmark.benchmarkEras, block => block.seasons),
    calibrationSeasons: benchmark.calibration.seasons, validationSeasons: benchmark.holdout.seasons,
    calibrationEras: Object.fromEntries(eras.map(([era, block]) => [era, block.seasons])),
    matchesPerSeason: benchmark.matchesPerSeason,
  },
  differenceDefinition: "Simulation minus observed in the named metric's units. Differences between percentages are percentage points.",
  overall: {
    reference: compareOverall(primary), byEra: eachReference(benchmark.benchmarkEras, compareOverall),
    bySeason: eachReference(benchmark.bySeason, compareOverall),
    calibration: overall(benchmark.calibration.totals), holdout: overall(benchmark.holdout.totals),
    calibrationEras: Object.fromEntries(eras.map(([era, block]) => [era, overall(block.totals)])),
    ...(holdoutGroups.length && { holdoutGroups: Object.fromEntries(holdoutGroups.map(([name, block]) => [name, overall(block.totals)])) }),
    legacy: legacyTotals, candidate: candidateTotals,
  },
  scenarios,
};
console.log(JSON.stringify(report, null, 2));
