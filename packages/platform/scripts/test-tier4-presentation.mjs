import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';

const profiles = [
  ['t20-learned-v2.1', 'tier4-v21-matches'],
  ['t20-catboost-10-trial-v1', 'tier4-catboost-weighted-10-matches'],
];
const fieldingKinds = ['catch', 'drop', 'stumping', 'runOut', 'boundaryStop', 'return', 'pastFielder'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

const { values } = parseArgs({ options: {
  baseline: { type: 'string' }, candidate: { type: 'string' }, matchups: { type: 'string' },
  archives: { type: 'string' }, centre: { type: 'string' }, repetitions: { type: 'string', default: '24' },
} });
for (const name of ['baseline', 'candidate', 'matchups', 'archives']) assert(values[name], `Supply --${name}.`);
const repetitions = Number(values.repetitions);
assert(Number.isInteger(repetitions) && repetitions >= 1 && repetitions <= 24, 'Use 1–24 repetitions.');
assert.notEqual(resolve(values.baseline), resolve(values.candidate), 'Use two separate copied releases.');

function loadRelease(directory) {
  const require = createRequire(join(resolve(directory), 'league.js'));
  return { engine: require('./engine.js'), broadcast: require('./scheduled-broadcast.js'), require };
}

function readCorpus(archiveName, matchupBytes) {
  const stem = join(values.archives, archiveName);
  const manifest = readJson(stem + '.manifest.json');
  assert.equal(hash(matchupBytes), manifest.matchupsSha256 ?? manifest.matchupInput.sha256);
  const bytes = readFileSync(stem + '.json.gz');
  assert.equal(hash(bytes), manifest.gzipSha256 ?? manifest.corpus.gzipSha256);
  return { matches: JSON.parse(gunzipSync(bytes)), ...manifest.seedDesign };
}

function gameplay(match) {
  const result = copy(match);
  delete result.fieldingTraceVersion;
  for (const innings of result.innings) for (const event of innings.events) delete event.fieldingTrace;
  return result;
}

function checkArchivedMatch(match, reference) {
  assert.equal(match.innings.length, reference.innings.length);
  for (const [i, innings] of match.innings.entries()) {
    const expected = reference.innings[i];
    assert.deepEqual([String(innings.teamId), String(innings.bowlingTeamId), innings.runs, innings.wickets, innings.target],
      [expected.team, expected.opposition, expected.runs, expected.wickets, expected.target]);
    assert.deepEqual(innings.batting.map(row => String(row.id)), expected.battingOrder);
    assert.equal(innings.events.length, expected.events.length);
    for (const [j, actual] of innings.events.entries()) {
      const event = expected.events[j];
      const { wides, noBalls, byes, legByes } = actual.extras;
      assert.deepEqual([String(actual.batterId), String(actual.bowlerId), actual.legal, actual.batRuns, actual.runs,
        wides, noBalls, byes, legByes], [event.batter, event.bowler, event.legal, event.batRuns, event.runs,
        event.wide, event.noBall, event.byes, event.legByes]);
      assert.equal(Number(actual.kind === 'wicket'), event.wickets.length);
      if (event.wickets.length) {
        const dismissal = actual.dismissal === 'caught' && actual.fielderId === actual.bowlerId ? 'caught and bowled' : actual.dismissal;
        assert.equal(dismissal, event.wickets[0].kind);
        assert.equal(String(actual.dismissedPlayerId), event.wickets[0].batter);
        if (actual.fielderId !== undefined) assert.equal(String(actual.fielderId), event.wickets[0].fielder);
      }
    }
  }
  assert.equal(match.result.winnerId === null ? null : String(match.result.winnerId) === reference.innings[0].team, reference.firstWon);
}

function checkMatchCentre(centre, replay, acceptedDeliveries) {
  const detail = { fixture: { format: 'T20' }, spectating: replay };
  const model = centre.build(detail, replay.events.length);
  const shots = model.wagonWheel.flatMap(sector => sector.events);
  assert.equal(new Set(shots.map(shot => shot.replayCursor)).size, shots.length, 'A ball can appear in only one wheel sector.');
  assert.equal(new Set(model.highlights.map(highlight => highlight.replayCursor)).size, model.highlights.length,
    'A delivery can appear only once in replay highlights.');
  assert.equal(shots.length, model.events.filter(event => event.shotSector).length);
  for (const shot of shots) {
    const event = replay.events[shot.replayCursor - 1];
    const accepted = acceptedDeliveries[shot.replayCursor - 1];
    assert.equal(event.batRuns, accepted.batRuns);
    assert(event.presentation.shot !== 'leave' && event.presentation.shot !== 'miss');
    assert(!(accepted.batRuns === 0 && (accepted.extras.wides || accepted.extras.byes || accepted.extras.legByes)),
      'An extra without bat contact must stay off the wagon wheel.');
    assert.equal(shot.shotSector, event.presentation.direction);
  }
  assert.deepEqual(model.events.map(event => event.replayCursor), replay.events.map((_, index) => index + 1),
    'Extra and legal deliveries with the same over label still need separate navigation targets.');
}

function checkReplay(original, updated, previousKickoff, newKickoff, kinds, expectations) {
  const kickoffAt = Date.UTC(2031, 5, 10, 12);
  const oldSnapshot = copy(previousKickoff);
  const newSnapshot = copy(newKickoff);
  const oldSchedule = original.broadcast.timeline(previousKickoff, kickoffAt);
  const oldArchive = original.broadcast.recordReplay(oldSchedule);
  const oldFeed = original.broadcast.archivedFeed(oldArchive);
  assert.deepEqual(updated.broadcast.archivedFeed(oldArchive), oldFeed, 'An existing archive must render identically.');
  const resumedOld = updated.broadcast.timeline(copy(oldSnapshot), kickoffAt);
  assert.deepEqual(updated.broadcast.recordReplay(resumedOld), oldArchive, 'An older kickoff must regenerate exactly its original replay.');
  assert.deepEqual(copy(resumedOld.completedMatch), copy(oldSchedule.completedMatch), 'An older prepared match must simulate exactly.');
  const inProgress = copy(oldSnapshot);
  original.engine.playOver(inProgress, true);
  assert.deepEqual(copy(updated.engine.simulate(copy(inProgress))), copy(original.engine.simulate(copy(inProgress))),
    'An older mid-match save must resume exactly and acquire no new fielding metadata.');

  const schedule = updated.broadcast.timeline(newKickoff, kickoffAt);
  assert.deepEqual(previousKickoff, oldSnapshot);
  assert.deepEqual(newKickoff, newSnapshot, 'Broadcast generation must not mutate a saved kickoff.');
  assert.equal(schedule.completeAt, oldSchedule.completeAt, 'Presentation should not alter delivery timing.');
  assert.deepEqual(schedule.events.map(event => event.releasedAt), oldSchedule.events.map(event => event.releasedAt));
  assert.equal(updated.broadcast.liveFeed(schedule, kickoffAt).events.length, 0);
  const archive = updated.broadcast.recordReplay(schedule);
  const replay = updated.broadcast.archivedFeed(archive);
  assert.equal(replay.events.length, schedule.events.length);
  checkMatchCentre(updated.centre, replay, schedule.completedMatch.innings.flatMap(inning => inning.events));
  const observed = schedule.events.flatMap((event, index) => event.fieldingTrace && kinds.has(event.fieldingTrace.kind) ? [{ event, index }] : []);
  for (const { event, index } of observed) {
    if (!kinds.has(event.fieldingTrace.kind)) continue;
    kinds.delete(event.fieldingTrace.kind);
    const expected = expectations.get(event.fieldingTrace.kind);
    const before = updated.broadcast.liveFeed(schedule, event.releasedAt - 1);
    const after = updated.broadcast.liveFeed(schedule, event.releasedAt);
    assert.equal(before.events.length, index, 'The fielding play is hidden before its ball is released.');
    assert.equal(after.events.length, index + 1);
    const shown = after.events[index];
    assert.deepEqual(shown.fieldingTrace, expected.trace);
    assert.equal(shown.presentation.fielding, expected.trace.kind);
    assert.equal(shown.presentation.fielder, expected.fielder);
    assert(shown.presentation.text.includes(expected.fielder), 'Commentary must name the recorded fielder.');
    assert.deepEqual(replay.events[index].presentation, shown.presentation);
    assert.deepEqual(replay.events[index].fieldingTrace, shown.fieldingTrace);
    const detail = { fixture: { format: 'T20' }, spectating: replay };
    const frame = updated.centre.build(detail, index + 1);
    assert.deepEqual(frame.events.at(-1).presentation, shown.presentation);
    const scrub = updated.centre.build(detail, index);
    assert.equal(scrub.events.length, index, 'Replay scrub must not reveal later events.');
    assert(scrub.highlights.every(highlight => highlight.replayCursor <= index));
    assert(scrub.wagonWheel.every(sector => sector.events.every(shot => shot.replayCursor <= index)));
    if (expected.trace.kind === 'drop' || expected.trace.kind === 'boundaryStop') {
      assert(frame.highlights.some(highlight => highlight.replayCursor === index + 1), 'Meaningful named fielding belongs in highlights.');
    }
  }
}

const original = loadRelease(values.baseline);
const updated = loadRelease(values.candidate);
updated.centre = updated.require(values.centre ? resolve(values.centre) : './match-centre-data.js');
const matchupBytes = readFileSync(values.matchups);
const matchups = JSON.parse(matchupBytes);
const results = {};
for (const [profile, archiveName] of profiles) {
  const { matches, repetitions: fullRepetitions, seedBase, seedStep } = readCorpus(archiveName, matchupBytes);
  assert.equal(matchups.length * fullRepetitions, matches.length);
  assert(repetitions <= fullRepetitions);
  const kinds = new Set(fieldingKinds);
  const totals = { matches: 0, balls: 0, legalBalls: 0, fielding: {}, checkedReplayPairs: 0 };
  for (const [matchupIndex, matchup] of matchups.entries()) {
    for (let repetition = 0; repetition < repetitions; repetition++) {
      const archiveIndex = matchupIndex * fullRepetitions + repetition;
      const reference = matches[archiveIndex];
      const seed = seedBase + seedStep * (archiveIndex + 1);
      const options = { ...matchup, format: 'T20', engineVersion: 'v2', t20Calibration: profile, seed };
      const oldKickoff = original.engine.createMatch(options);
      const newKickoff = updated.engine.createMatch({ ...options, fieldingTraceVersion: 1 });
      assert.equal(newKickoff.fieldingTraceVersion, 1);
      assert.deepEqual(gameplay(newKickoff), copy(oldKickoff), 'New kickoff state must preserve all cricket settings.');
      const completed = updated.engine.simulate(copy(newKickoff));
      assert.deepEqual(gameplay(completed), copy(original.engine.simulate(copy(oldKickoff))), 'Whole gameplay state, including the final RNG, must match.');
      checkArchivedMatch(completed, reference);
      totals.matches++;
      const opportunities = new Map();
      for (const innings of completed.innings) {
        const fielders = (innings.bowlingTeamId === completed.home.id ? completed.home : completed.away).players;
        for (const event of innings.events) {
          totals.balls++;
          totals.legalBalls += Number(event.legal);
          const trace = event.fieldingTrace;
          if (!trace) continue;
          assert(fieldingKinds.includes(trace.kind));
          const fielder = fielders.find(player => player.id === trace.fielderId)?.name;
          assert(fielder, 'A recorded fielder must belong to the performing side.');
          if (trace.kind === 'drop') assert.notEqual(event.kind, 'wicket', 'A missed catch cannot be a caught dismissal.');
          const dismissal = { catch: 'caught', runOut: 'run out', stumping: 'stumped' }[trace.kind];
          if (dismissal) assert.equal(event.dismissal, dismissal);
          totals.fielding[trace.kind] = (totals.fielding[trace.kind] ?? 0) + 1;
          if (kinds.has(trace.kind) && !opportunities.has(trace.kind)) opportunities.set(trace.kind, { trace, fielder });
        }
      }
      if (opportunities.size) {
        checkReplay(original, updated, oldKickoff, newKickoff, kinds, opportunities);
        totals.checkedReplayPairs++;
      }
    }
  }
  assert(kinds.size === 0, 'Missing coverage for ' + [...kinds].join(', '));
  results[profile] = totals;
}

console.log(JSON.stringify({ offline: true, rehearsed: results,
  exactGameplayAndFinalRandomState: true, copiedKickoffsMidMatchSavesAndOlderReplayBytesPreserved: true,
  namedFieldingVisibleOnlyAfterRelease: true }, null, 2));
