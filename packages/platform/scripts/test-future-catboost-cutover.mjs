import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const baselineProfile = 't20-learned-v2.1';
const trialProfile = 't20-catboost-10-trial-v1';
const cutoffName = 'CREASECRAFT_T20_CATBOOST_AFTER';
const startTime = Date.UTC(2030, 0, 1, 12);
const saved = value => JSON.parse(JSON.stringify(value));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function loadLeague(release) {
  const require = createRequire(join(release, 'league.js'));
  const game = require('./league.js');
  return { game, career: globalThis.CricketCareer };
}

function foundingLeague(game) {
  const clubs = game.catalog();
  const state = game.create({ name: 'Future CatBoost test', seed: 109, founding: true, production: true,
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

function protectedResults(state) {
  return Object.fromEntries(state.career.fixtures.filter(fixture => fixture.result).map(fixture =>
    [fixture.id, digest([fixture.result, fixture.broadcastReplay])]));
}

function settleCurrentRound(game, state) {
  assert(state.round.kickedOffAt);
  const finishAt = game.nextDueAt(state);
  assert(finishAt > state.round.kickoffAt);
  assert(game.advanceDue(state, finishAt));
}

function activeFeed(game, state, at) {
  const fixture = state.career.fixtures.find(item => item.round === state.career.round && !item.result);
  const manager = Object.values(state.members).find(member => member.clubId === fixture.homeId);
  const feed = game.fixtureView(state, manager.id, fixture.id, at);
  assert.equal(feed.fixture.status, 'live');
  assert(feed.spectating.events.length >= 2);
  return digest(feed);
}

function capture(release) {
  const { game, career } = loadLeague(release);
  const state = foundingLeague(game);
  assert(game.advanceDue(state, state.round.kickoffAt));
  settleCurrentRound(game, state);
  const beforeLock = saved(state);
  assert(career.getRoundFixtures(state.career).every(fixture => fixture.kind === 'cup'));
  const cutoff = state.round.kickoffAt + 60_000;
  assert(game.advanceDue(state, state.round.orderLockAt));
  assert(Object.values(state.round.matches).every(entry => entry.prepared.t20Calibration.version === baselineProfile));
  const locked = saved(state);
  assert(game.advanceDue(state, state.round.kickoffAt));
  const live = saved(state);
  const feed = activeFeed(game, state, cutoff);
  settleCurrentRound(game, state);
  const originalResults = protectedResults(state);

  // A delayed sweep might reach the old order lock only after the service restarts.
  assert(game.advanceDue(beforeLock, cutoff));
  const delayedLock = digest(beforeLock.round.matches);
  return { cutoff, locked, live, feed, originalResults, delayedLock };
}

function verify(release, baseline) {
  process.env[cutoffName] = String(baseline.cutoff);
  const { game, career } = loadLeague(release);
  const live = saved(baseline.live);
  const originalSchedule = schedule(live);
  const past = protectedResults(live);
  const previousMatchState = digest(live);
  assert.equal(activeFeed(game, live, baseline.cutoff), baseline.feed);
  assert.equal(game.advanceDue(live, baseline.cutoff), false);
  assert.equal(digest(live), previousMatchState);

  const fromLock = saved(baseline.locked);
  assert(game.advanceDue(fromLock, baseline.cutoff));
  assert.equal(digest(fromLock.round.matches), digest(live.round.matches));
  assert.equal(activeFeed(game, fromLock, baseline.cutoff), baseline.feed);

  const delayed = saved(baseline.locked);
  delete delayed.round.ordersLockedAt;
  delayed.round.matches = {};
  assert(game.advanceDue(delayed, baseline.cutoff));
  assert.equal(digest(delayed.round.matches), baseline.delayedLock);
  assert.equal(activeFeed(game, delayed, baseline.cutoff), baseline.feed);

  const atBoundary = saved(baseline.locked);
  delete atBoundary.round.ordersLockedAt;
  atBoundary.round.matches = {};
  atBoundary.round.orderLockAt = baseline.cutoff;
  atBoundary.round.kickoffAt = baseline.cutoff + 60_000;
  for (const fixture of career.getRoundFixtures(atBoundary.career)) {
    fixture.orderLockAt = atBoundary.round.orderLockAt;
    fixture.kickoffAt = atBoundary.round.kickoffAt;
  }
  assert(game.advanceDue(atBoundary, baseline.cutoff));
  assert(Object.values(atBoundary.round.matches).every(entry => entry.prepared.t20Calibration.version === baselineProfile));

  settleCurrentRound(game, live);
  assert.deepEqual(protectedResults(live), baseline.originalResults);
  assert.deepEqual(schedule(live), originalSchedule);

  const future = new Set();
  for (let round = 0; round < 6 && future.size < 2; round++) {
    const fixtures = career.getRoundFixtures(live.career);
    assert(live.round.orderLockAt > baseline.cutoff);
    assert(game.advanceDue(live, live.round.orderLockAt));
    for (const fixture of fixtures) {
      assert.equal(live.round.matches[fixture.id].prepared.t20Calibration.version, trialProfile);
      future.add(fixture.kind);
    }
    const restarted = saved(live);
    assert(game.advanceDue(restarted, restarted.round.kickoffAt));
    for (const fixture of fixtures) assert.equal(restarted.round.matches[fixture.id].match.t20Calibration.version, trialProfile);
    settleCurrentRound(game, restarted);
    for (const fixture of fixtures) {
      const settled = restarted.career.fixtures.find(item => item.id === fixture.id);
      assert.equal(settled.result.t20CalibrationVersion, trialProfile);
      const manager = Object.values(restarted.members).find(member => member.clubId === fixture.homeId);
      const archive = game.fixtureView(restarted, manager.id, fixture.id).spectating;
      assert(archive?.complete && archive.events.length > 0);
    }
    for (const [id, hash] of Object.entries(baseline.originalResults)) {
      const fixture = restarted.career.fixtures.find(item => item.id === id);
      assert.equal(digest([fixture.result, fixture.broadcastReplay]), hash);
    }
    assert.deepEqual(schedule(restarted), originalSchedule);
    Object.assign(live, restarted);
  }
  assert.deepEqual(future, new Set(['league', 'cup']));

  const nonT20 = saved(baseline.locked);
  delete nonT20.round.ordersLockedAt;
  nonT20.round.matches = {};
  nonT20.round.orderLockAt = baseline.cutoff + 60_000;
  nonT20.round.kickoffAt = baseline.cutoff + 120_000;
  const odi = career.getRoundFixtures(nonT20.career)[0];
  odi.format = 'ODI';
  for (const fixture of career.getRoundFixtures(nonT20.career)) {
    fixture.orderLockAt = nonT20.round.orderLockAt;
    fixture.kickoffAt = nonT20.round.kickoffAt;
  }
  assert(game.advanceDue(nonT20, nonT20.round.orderLockAt));
  assert.equal(nonT20.round.matches[odi.id].prepared.format, 'ODI');
  assert.equal(nonT20.round.matches[odi.id].prepared.t20Calibration, undefined);

  return { pastResultsAndReplays: Object.keys(past).length, liveFeedAndSaveExact: true,
    protectedMatchesAfterSettlement: Object.keys(baseline.originalResults).length,
    preparedAndDelayedLocksExact: true, cutoffBoundaryProtected: true,
    scheduleExact: true, odiProfileUnchanged: true, newProfiles: [...future] };
}

function runWorker(mode, release, input) {
  const env = { ...process.env };
  delete env[cutoffName];
  const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', mode, release], {
    env, encoding: 'utf8', input, maxBuffer: 100 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${mode} rehearsal failed\n${result.stderr}`);
  return result.stdout;
}

const [, , first, second, third] = process.argv;
if (first === '--worker') {
  const outcome = second === 'capture' ? capture(third) : verify(third, JSON.parse(readFileSync(0, 'utf8')));
  process.stdout.write(JSON.stringify(outcome));
} else {
  assert(first && second, 'Usage: node test-future-catboost-cutover.mjs <original-release> <candidate-release>');
  const original = runWorker('capture', resolve(first));
  const disabled = runWorker('capture', resolve(second));
  assert.equal(digest(JSON.parse(disabled)), digest(JSON.parse(original)),
    'The candidate release must reproduce the original with the cutover disabled');
  const outcome = runWorker('verify', resolve(second), original);
  console.log(JSON.stringify({ withoutCutoverExact: true, ...JSON.parse(outcome) }, null, 2));
}
