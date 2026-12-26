import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const configName = 'match-coverage-future.json';
const startTime = Date.UTC(2030, 0, 1, 12);
const clone = value => JSON.parse(JSON.stringify(value));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function foundingLeague(game) {
  const clubs = game.catalog();
  const state = game.create({ name: 'Future match coverage rehearsal', seed: 109, founding: true, production: true,
    managerId: 'manager-0', displayName: 'Host', clubId: clubs[0].id, now: startTime });
  for (const [index, club] of clubs.entries()) {
    if (index > 0) game.join(state, { managerId: `manager-${index}`, displayName: `Manager ${index}`,
      clubId: club.id, now: startTime });
  }
  return state;
}

const schedule = state => state.career.fixtures.map(({ id, competitionId, kind, stage, homeFrom, awayFrom,
  format, round, week, kickoffAt, orderLockAt }) => ({ id, competitionId, kind, stage, homeFrom, awayFrom,
  format, round, week, kickoffAt, orderLockAt }));

function view(game, state, fixture, at) {
  const manager = Object.values(state.members).find(member => member.clubId === fixture.homeId);
  assert(manager, 'The replay fixture needs a manager who can watch it.');
  return game.fixtureView(state, manager.id, fixture.id, at);
}

function storedResults(game, state, at) {
  return Object.fromEntries(state.career.fixtures.filter(fixture => fixture.result).map(fixture =>
    [fixture.id, digest([fixture.result, fixture.broadcastReplay, view(game, state, fixture, at).spectating])]));
}

function settle(game, state) {
  assert(state.round.kickedOffAt);
  const finish = game.nextDueAt(state);
  assert(finish > state.round.kickoffAt);
  assert(game.advanceDue(state, finish));
  return finish;
}

function assertCoverage(feed, enabled) {
  assert(feed?.events.length > 0);
  assert.equal(feed.fieldingTraceVersion, enabled ? 1 : undefined);
  if (enabled) {
    assert(feed.events.every(event => event.batterId != null && event.bowlerId != null && Number.isFinite(event.batRuns)));
    const named = feed.events.filter(event => event.fieldingTrace);
    assert(named.length > 0, 'The fixture needs a released fielding play.');
    for (const { fieldingTrace, presentation } of named) {
      assert.equal(fieldingTrace.kind, presentation.fielding);
      assert(presentation.fielder && presentation.text.includes(presentation.fielder));
    }
  } else {
    assert(feed.events.every(event => !Object.hasOwn(event, 'fieldingTrace')), 'The fixture must be on legacy coverage.');
  }
}

function moveSyntheticRound(state, fixtures, lockAt, kickoffAt) {
  state.round.orderLockAt = lockAt;
  state.round.kickoffAt = kickoffAt;
  for (const fixture of fixtures) {
    fixture.orderLockAt = lockAt;
    fixture.kickoffAt = kickoffAt;
  }
}

function rehearse(release, enabled) {
  const require = createRequire(join(release, 'league.js'));
  const game = require('./league.js');
  const career = globalThis.CricketCareer;
  const currentFixtures = state => career.getRoundFixtures(state.career);
  const state = foundingLeague(game);
  assert(game.advanceDue(state, state.round.kickoffAt));
  const firstFinish = settle(game, state);
  const oldPublished = storedResults(game, state, firstFinish);
  assert(Object.keys(oldPublished).length > 0);
  const originals = schedule(state);
  assert(currentFixtures(state).every(fixture => fixture.kind === 'cup'));
  const cutoff = state.round.kickoffAt + 60_000;
  const unlocked = clone(state);
  assert(game.advanceDue(state, state.round.orderLockAt));
  const locked = clone(state);
  for (const entry of Object.values(locked.round.matches)) assert.equal(entry.prepared.fieldingTraceVersion, undefined);
  assert(game.advanceDue(state, state.round.kickoffAt));
  const live = clone(state);
  const beforeView = digest(live);
  const oldLive = currentFixtures(live).map(fixture => view(game, live, fixture, cutoff));
  for (const item of oldLive) {
    assert.equal(item.fixture.status, 'live');
    assertCoverage(item.spectating, false);
  }
  assert.equal(digest(live), beforeView);
  assert.equal(game.advanceDue(live, cutoff), false);
  assert.equal(digest(live), beforeView);

  const fromLock = clone(locked);
  assert(game.advanceDue(fromLock, cutoff));
  assert.equal(digest(fromLock.round.matches), digest(live.round.matches));
  assert.deepEqual(currentFixtures(fromLock).map(fixture => view(game, fromLock, fixture, cutoff)), oldLive);

  const delayed = clone(unlocked);
  assert(game.advanceDue(delayed, cutoff));
  assert.equal(digest(delayed.round.matches), digest(live.round.matches));
  assert.deepEqual(currentFixtures(delayed).map(fixture => view(game, delayed, fixture, cutoff)), oldLive);

  const boundary = clone(unlocked);
  moveSyntheticRound(boundary, currentFixtures(boundary), cutoff, cutoff + 60_000);
  assert(game.advanceDue(boundary, cutoff));
  for (const entry of Object.values(boundary.round.matches)) assert.equal(entry.prepared.fieldingTraceVersion, undefined);

  const justAfterBoundary = clone(unlocked);
  moveSyntheticRound(justAfterBoundary, currentFixtures(justAfterBoundary), cutoff + 1, cutoff + 60_000);
  assert(game.advanceDue(justAfterBoundary, cutoff + 1));
  for (const entry of Object.values(justAfterBoundary.round.matches)) {
    assert.equal(entry.prepared.fieldingTraceVersion, enabled ? 1 : undefined);
  }

  const previouslyPrepared = clone(locked);
  moveSyntheticRound(previouslyPrepared, currentFixtures(previouslyPrepared), cutoff + 1, cutoff + 60_000);
  assert(game.advanceDue(previouslyPrepared, previouslyPrepared.round.kickoffAt));
  for (const entry of Object.values(previouslyPrepared.round.matches)) assert.equal(entry.match.fieldingTraceVersion, undefined);

  const oldFinish = settle(game, live);
  const protectedResults = storedResults(game, live, oldFinish);
  for (const [id, hash] of Object.entries(oldPublished)) assert.equal(protectedResults[id], hash);
  assert.deepEqual(schedule(live), originals);
  const protectedState = { cutoff, oldPublished, feed: digest(oldLive), live: beforeView, locked: digest(locked),
    delayed: digest(delayed), boundary: digest(boundary), previouslyPrepared: digest(previouslyPrepared),
    schedule: digest(originals), protectedResults };

  const futureKinds = new Set();
  const futureResults = {};
  const futurePlay = {};
  const futureCoverage = {};
  let next = live;
  for (let round = 0; round < 6 && futureKinds.size < 2; round++) {
    const fixtures = currentFixtures(next);
    assert(fixtures.length > 0);
    assert(next.round.orderLockAt > cutoff);
    assert(game.advanceDue(next, next.round.orderLockAt));
    for (const fixture of fixtures) {
      assert.equal(next.round.matches[fixture.id].prepared.fieldingTraceVersion, enabled ? 1 : undefined);
    }
    next = clone(next);
    assert(game.advanceDue(next, next.round.kickoffAt));
    for (const fixture of fixtures) {
      assert.equal(next.round.matches[fixture.id].match.fieldingTraceVersion, enabled ? 1 : undefined);
      const opening = view(game, next, fixture, next.round.kickoffAt).spectating;
      assert.equal(opening.fieldingTraceVersion, enabled ? 1 : undefined);
      assert.equal(opening.events.length, 0);
      const liveFeed = view(game, next, fixture, next.round.kickoffAt + 120_000).spectating;
      assertCoverage(liveFeed, enabled);
    }
    const finish = settle(game, next);
    for (const fixture of fixtures) {
      const settled = next.career.fixtures.find(item => item.id === fixture.id);
      const replay = view(game, next, settled, finish).spectating;
      assert(replay.complete);
      assertCoverage(replay, enabled);
      futureKinds.add(settled.kind);
      futureResults[fixture.id] = digest(settled.result);
      futurePlay[fixture.id] = digest([replay.innings, replay.events.map(({ inningsIndex, number, score, wickets, balls,
        runs, over, kind, legal, text, crease, releasedAt }) => ({ inningsIndex, number, score, wickets, balls, runs,
        over, kind, legal, text, crease, releasedAt }))]);
      futureCoverage[fixture.id] = digest(settled.broadcastReplay);
    }
    const after = storedResults(game, next, finish);
    for (const [id, hash] of Object.entries(protectedResults)) assert.equal(after[id], hash);
    assert.deepEqual(schedule(next), originals);
  }
  assert.deepEqual(futureKinds, new Set(['league', 'cup']));
  return { protectedState, futureResults, futurePlay, futureCoverage, futureKinds: [...futureKinds] };
}

function stage(source, destination) {
  mkdirSync(destination);
  for (const file of readdirSync(source, { withFileTypes: true })) {
    if (file.isFile() && /\.(?:js|cjs|json)$/.test(file.name) && file.name !== configName) {
      copyFileSync(join(source, file.name), join(destination, file.name));
    }
  }
}

function worker(release, enabled) {
  const env = { ...process.env };
  delete env.CREASECRAFT_MATCH_COVERAGE_AFTER;
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', release, String(enabled)], {
    env, encoding: 'utf8', maxBuffer: 5 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Coverage rehearsal failed in ${release}\n${result.stderr}`);
  return JSON.parse(result.stdout);
}

const [, , first, second, third] = process.argv;
if (first === '--worker') {
  process.stdout.write(JSON.stringify(rehearse(second, third === 'true')));
} else {
  assert(first && second, 'Usage: node test-future-match-coverage.mjs <original-release> <candidate-release>');
  const scratchParent = resolve(tmpdir());
  const scratch = mkdtempSync(join(scratchParent, 'creasecraft-match-coverage-'));
  try {
    const originalRelease = join(scratch, 'original');
    const candidateRelease = join(scratch, 'candidate');
    stage(resolve(first), originalRelease);
    stage(resolve(second), candidateRelease);
    const original = worker(originalRelease, false);
    assert.deepEqual(worker(candidateRelease, false), original, 'The candidate with coverage disabled must reproduce the old release.');
    writeFileSync(join(candidateRelease, configName), JSON.stringify({ fieldingTraceVersion: 1,
      afterGameTime: original.protectedState.cutoff }), { flag: 'wx' });
    const enabled = worker(candidateRelease, true);
    assert.deepEqual(enabled.protectedState, original.protectedState, 'Past, locked, live and delayed old fixtures must stay byte-exact.');
    assert.deepEqual(enabled.futureResults, original.futureResults, 'New coverage must preserve future cricket outcomes.');
    assert.deepEqual(enabled.futurePlay, original.futurePlay, 'New coverage must preserve every released delivery and its timing.');
    for (const [id, hash] of Object.entries(enabled.futureCoverage)) assert.notEqual(hash, original.futureCoverage[id]);
    console.log(JSON.stringify({ offline: true, disabledReleaseExact: true, archivedAndSettledResultsExact: true,
      lockedLiveAndDelayedFeedsExact: true, lockAtCutoffProtected: true, schedulesExact: true,
      protectedFixturesChecked: Object.keys(enabled.protectedState.protectedResults).length,
      futureResultsExact: true, futureCoverageFixtureKinds: enabled.futureKinds,
      futureFixturesChecked: Object.keys(enabled.futureResults).length }, null, 2));
  } finally {
    assert.equal(dirname(resolve(scratch)), scratchParent);
    rmSync(scratch, { recursive: true, force: true });
  }
}
