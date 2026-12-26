import test from 'node:test';
import assert from 'node:assert/strict';
import leagueGame from '../../../league.js';
import scheduledBroadcast from '../../../scheduled-broadcast.js';

const now = Date.UTC(2026, 11, 29, 12);
const hour = 3_600_000;
const day = 24 * hour;
const week = 7 * 24 * hour;
const clubs = leagueGame.catalog();
const host = 'manager-0';

function start() {
  return leagueGame.create({ name: 'Founding League', seed: 109,
    managerId: host, displayName: 'Host', clubId: clubs[0].id, clubName: 'River Sprinters',
    now, founding: true });
}

function fill(league, start = 1, end = clubs.length) {
  for (let index = start; index < end; index++) {
    leagueGame.join(league, { managerId: 'manager-' + index, displayName: 'Manager ' + index,
      clubId: clubs[index].id, now: now + index * hour });
  }
}

test('the eighth human seat publishes one fixed seven-week T20 schedule and its cup', () => {
  const league = start();
  fill(league, 1, 7);
  assert.equal(league.phase, 'lobby');
  assert.equal(leagueGame.nextDueAt(league), null);
  assert.deepEqual(leagueGame.view(league, host).schedule, []);
  assert.equal(leagueGame.foundingCalendar(league).startsAt, null);
  assert.throws(() => leagueGame.act(league, host, { action: 'start-league' }, now), /published calendar/);

  fill(league, 7);
  assert.equal(league.phase, 'running');
  assert.equal(Object.values(league.members).length, 8);
  const state = leagueGame.view(league, host);
  assert.equal(state.club.name, 'River Sprinters');
  assert.equal(state.squad.length, 16);
  assert.equal(state.club.budget, 1_500_000);
  assert.equal(state.matchweek.phase, 'OPEN');
  assert.equal(state.canAdvance, false);
  assert.equal(state.founding.startsAt, Date.UTC(2027, 0, 2, 18));
  assert.equal(state.founding.endsAt, state.founding.startsAt + 7 * week);
  assert.deepEqual(state.founding.transition, {
    season: 2,
    closesAt: state.founding.endsAt,
    rolloverAt: state.founding.endsAt + day,
    startsAt: Date.UTC(2027, 1, 27, 18),
  });
  assert.equal(state.matchweek.orderLockAt, state.founding.startsAt - 2 * hour);
  const leagueFixtures = state.schedule.filter((fixture) => fixture.kind === 'league');
  const cup = state.schedule.filter((fixture) => fixture.kind === 'cup');
  assert.equal(leagueFixtures.length, 28);
  assert.equal(cup.length, 7);
  assert.equal(new Set(leagueFixtures.map(({ homeId, awayId }) => [homeId, awayId].sort().join('/'))).size, 28);
  assert.equal(new Set(state.schedule.map(({ format }) => format)).size, 1);
  for (const club of clubs) {
    const atHome = leagueFixtures.filter(({ homeId }) => homeId === club.id).length;
    assert.ok(atHome === 3 || atHome === 4);
  }
  for (const fixture of leagueFixtures) {
    assert.equal(fixture.kickoffAt, state.founding.startsAt + (fixture.week - 1) * week);
    assert.equal(fixture.orderLockAt, fixture.kickoffAt - 2 * hour);
  }
  assert.deepEqual(cup.map(({ week }) => week), [2, 2, 2, 2, 4, 4, 6]);
  assert.ok(cup.every(({ kickoffAt }) => new Date(kickoffAt).getUTCDay() === 3));
  assert.throws(() => leagueGame.join(league, { managerId: 'extra', displayName: 'Extra', clubId: clubs[0].id, now }),
    /filled all eight manager seats/);
});

test('submitting both XIs never starts the match early and the last complete XI survives a draft and restart', () => {
  const initial = start();
  fill(initial);
  const state = leagueGame.view(initial, host);
  const opponentId = state.fixture.homeId === state.clubId ? state.fixture.awayId : state.fixture.homeId;
  const other = Object.values(initial.members).find(({ clubId }) => clubId === opponentId).id;
  const lineup = [...state.lineups.T20].reverse();
  const lock = state.matchweek.orderLockAt;
  const kickoff = state.matchweek.kickoffAt;
  const select = (playerIds) => ({ action: 'lineup', value: { format: 'T20', playerIds } });
  leagueGame.act(initial, host, select(lineup), lock - hour);
  for (const manager of [host, other]) {
    leagueGame.act(initial, manager, { action: 'ready', value: true, fixtureId: state.fixture.id }, lock - hour);
  }
  assert.equal(leagueGame.view(initial, host).match, null);
  assert.throws(() => leagueGame.act(initial, host, { action: 'advance-round' }, lock - hour), /published calendar/);
  assert.throws(() => leagueGame.act(initial, host, { action: 'simulate', fixtureId: state.fixture.id }, lock - hour),
    /follow the league clock/);
  leagueGame.act(initial, host, select(lineup.slice(0, 10)), lock - hour);
  assert.equal(leagueGame.advanceDue(initial, lock - 1), false);
  assert.throws(() => leagueGame.act(initial, host, select(lineup), lock), /locked/);
  assert.equal(leagueGame.advanceDue(initial, lock), true);
  assert.equal(leagueGame.view(initial, host).matchweek.phase, 'ORDERS_LOCKED');

  const restarted = JSON.parse(JSON.stringify(initial));
  assert.equal(leagueGame.advanceDue(restarted, kickoff + hour), true);
  const result = leagueGame.fixtureView(restarted, host, state.fixture.id).fixture.result;
  assert.deepEqual(result.lineups[state.clubId], lineup);
  const after = leagueGame.view(restarted, host);
  assert.equal(after.schedule.filter(({ result }) => result).length, 4);
  assert(after.lastMatchweek.closedAt > kickoff && after.lastMatchweek.closedAt < kickoff + hour);
  assert.equal(leagueGame.advanceDue(restarted, kickoff + hour), false);
  assert.equal(restarted.career.ledger.filter(({ source }) => source?.endsWith(':wages')).length, 8);
});

test('scheduled deliveries release on the league clock and persist as a replay after settlement', () => {
  const league = start();
  fill(league);
  const { fixture, matchweek } = leagueGame.view(league, host, now);
  const kickoff = matchweek.kickoffAt;
  const spectator = Object.values(league.members).find(({ clubId }) => ![fixture.homeId, fixture.awayId].includes(clubId)).id;
  const watch = (state, time) => leagueGame.fixtureView(state, spectator, fixture.id, time);
  assert.equal(watch(league, kickoff - 1).spectating, undefined);
  assert.equal(leagueGame.advanceDue(league, kickoff), true);
  assert.equal(watch(league, kickoff).fixture.status, 'live');
  const opening = watch(league, kickoff + 4_999).spectating;
  assert.equal(opening.events.length, 0);
  assert.equal(opening.innings.length, 1);
  const { batters, bowler, partnership } = opening.innings[0].opening;
  assert.equal(batters.length, 2);
  assert.notEqual(batters[0].id, batters[1].id);
  assert(batters.every(batter => batter.name && batter.runs === 0 && batter.balls === 0));
  assert.equal(batters.filter(batter => batter.striker).length, 1);
  assert(bowler.name);
  assert.deepEqual(partnership, { runs: 0, balls: 0 });
  assert.equal(opening.innings[0].maxBalls, 120);
  assert.equal(opening.innings[0].target, null);
  assert(opening.details.toss.winnerName);
  assert(['bat', 'bowl'].includes(opening.details.toss.decision));
  assert.deepEqual(opening.details.lineups.map(side => side.players.length), [11, 11]);
  assert(opening.details.lineups.every(side => side.players.every(player => player.name && !('batting' in player))));
  const first = watch(league, kickoff + 5_000).spectating;
  assert.equal(first.events.length, 1);
  assert.equal(first.events[0].releasedAt, kickoff + 5_000);
  assert.equal(first.innings.length, 1);
  assert.equal(first.innings[0].runs, first.events[0].score);
  assert.equal(first.events[0].crease.bowler.id, bowler.id);
  assert.equal(first.events[0].crease.bowler.balls, Number(first.events[0].legal));
  assert.equal(first.events[0].crease.batters.filter(batter => batter.striker).length, 1);
  assert.equal(first.events[0].delivery.batter.id, batters.find(batter => batter.striker).id);
  assert.equal(first.events[0].delivery.bowlerId, bowler.id);
  assert.equal(first.events[0].delivery.bowlerRuns, first.events[0].crease.bowler.runs);
  assert.equal(first.events[0].delivery.batter.balls, Number(first.events[0].legal));
  assert.equal(watch(league, kickoff + 60_000).fixture.result, null);
  assert.equal(watch(league, kickoff + 60_000).spectating.events.length, 12);
  assert.equal(league.career.ledger.length, 0);

  const rebooted = JSON.parse(JSON.stringify(league));
  assert.deepEqual(watch(rebooted, kickoff + 60_000), watch(league, kickoff + 60_000));
  const end = leagueGame.nextDueAt(rebooted);
  assert(end > kickoff + 60_000);
  assert.equal(leagueGame.advanceDue(rebooted, end - 1), false);
  assert.equal(leagueGame.advanceDue(rebooted, end), true);
  const final = watch(rebooted, end);
  assert.equal(final.fixture.status, 'complete');
  assert.equal(final.fixture.replayAvailable, true);
  assert.equal(final.spectating.complete, true);
  assert.equal(final.spectating.nextDeliveryAt, null);
  assert.equal(final.spectating.details, undefined);
  assert(final.spectating.events.every(event => !('delivery' in event)));
  assert(final.spectating.events.length > 12);
  assert.deepEqual(final.spectating.innings.map(({ runs, wickets, balls }) => [runs, wickets, balls]),
    final.fixture.result.innings.map(({ runs, wickets, balls }) => [runs, wickets, balls]));
  assert.equal(JSON.stringify(leagueGame.view(rebooted, host, end)).includes('broadcastReplay'), false);
  assert.equal(leagueGame.advanceDue(rebooted, end), false);
});

test('a scheduled cup tie releases Super Over deliveries before the broadcast ends', () => {
  const model = globalThis.CricketCareer;
  const career = model.createCareer(109, { founding: true });
  const fixture = { id: '1-77', format: 'T20', kind: 'cup', homeId: clubs[0].id, awayId: clubs[1].id };
  const start = model.createMatch(career, fixture);
  const timeline = scheduledBroadcast.timeline(start, now, scheduledBroadcast.timing, (match, observe) => {
    const deciders = [];
    model.recordResult(career, fixture, match, {
      onSuperOver: over => deciders.push(over),
      onSuperOverDelivery: observe,
    });
    return deciders;
  });
  assert.equal(timeline.completedMatch.result.winnerId, null);
  const finalRegulationBall = timeline.events.findLast(event => event.inningsIndex === 1);
  const firstDeciderBall = timeline.events.find(event => event.inningsIndex === 2);
  assert.equal(firstDeciderBall.releasedAt - finalRegulationBall.releasedAt, 50_000);
  const tied = scheduledBroadcast.liveFeed(timeline, finalRegulationBall.releasedAt);
  assert.equal(tied.complete, false);
  assert.equal(tied.innings.length, 2);
  assert(tied.events.every(event => event.inningsIndex < 2));
  const replay = scheduledBroadcast.archivedFeed(scheduledBroadcast.recordReplay(timeline));
  assert.equal(replay.complete, true);
  assert(replay.innings.slice(2).every(inning => inning.superOver));
  assert(replay.events.some(event => event.inningsIndex >= 2));
  assert(replay.events.every(event => event.crease.batters.length === 2 && event.crease.bowler.name));
  assert(replay.innings.slice(2).every(inning => inning.maxBalls === 6 && inning.opening.batters.length === 2));
  assert.equal(model.recordResult(career, fixture, timeline.completedMatch).tieBreak.type, 'super-over');
});

test('a delayed sweep settles the league, separate cup and week-eight board exactly once', () => {
  const league = start();
  fill(league);
  const { endsAt } = leagueGame.foundingCalendar(league);
  assert.equal(leagueGame.advanceDue(league, endsAt - 1), true);
  assert.equal(league.phase, 'offseason');
  assert.equal(leagueGame.foundingCalendar(league).endedAt, null);
  assert.equal(leagueGame.nextDueAt(league), endsAt);
  const state = leagueGame.view(league, host, endsAt - 1);
  assert.equal(state.schedule.filter(({ result }) => result).length, 35);
  assert.ok(state.standings.T20[0].rows.every(({ played }) => played === 7));
  assert.equal(state.founding.championId, state.standings.T20[0].rows[0].teamId);
  assert.equal(state.founding.cupWinnerId, state.cups['t20-cup'].at(-1).fixtures[0].result.advanceId);
  assert.equal(state.founding.transition.placement.clubId, state.clubId);
  assert.equal(league.career.ledger.filter(({ source }) => source?.endsWith(':wages')).length, 56);
  assert.equal(league.career.ledger.filter(({ source }) => source?.endsWith(':distribution')).length, 56);
  assert.throws(() => leagueGame.act(league, host, { action: 'new-season' }, endsAt), /published calendar/);
  const ledger = structuredClone(league.career.ledger);
  const restarted = structuredClone(league);
  assert.equal(leagueGame.advanceDue(restarted, endsAt), true);
  assert.equal(leagueGame.foundingCalendar(restarted).endedAt, endsAt);
  assert.equal(leagueGame.nextDueAt(restarted), endsAt + day);
  assert.equal(leagueGame.advanceDue(restarted, endsAt + day - 1), false);
  assert.deepEqual(restarted.career.ledger, ledger);

  const oldClubs = restarted.career.teams.map(({ id, budget, roster }) => ({ id, budget, roster }));
  const oldFixtures = structuredClone(restarted.career.fixtures);
  assert.equal(leagueGame.advanceDue(restarted, endsAt + day), true);
  const seasonTwo = leagueGame.view(restarted, host);
  assert.equal(seasonTwo.season, 2);
  assert.equal(seasonTwo.founding.startsAt, state.founding.transition.startsAt);
  assert.deepEqual(seasonTwo.founding.divisionChanges.find(move => move.clubId === state.clubId), state.founding.transition.placement);
  assert.equal(seasonTwo.matchweek.phase, 'OPEN');
  assert.deepEqual(seasonTwo.standings.T20.map(({ division, rows }) => [division, rows.length]), [[1, 4], [2, 4]]);
  assert.deepEqual(new Set(seasonTwo.standings.T20[0].rows.map(({ teamId }) => teamId)),
    new Set(state.standings.T20[0].rows.slice(0, 4).map(({ teamId }) => teamId)));
  assert.deepEqual(restarted.career.teams.map(({ id, budget, roster }) => ({ id, budget, roster })), oldClubs);
  assert.deepEqual(restarted.career.ledger, ledger);
  assert.deepEqual(restarted.career.archives[0].fixtures, oldFixtures);
  assert.equal(seasonTwo.archives[0].season, 1);
  assert.equal(seasonTwo.archives[0].schedule.length, 35);
  assert.deepEqual(seasonTwo.archives[0].standings.T20[0].rows.map(({ teamId, points }) => ({ teamId, points })),
    state.standings.T20[0].rows.map(({ teamId, points }) => ({ teamId, points })));
  assert.deepEqual(leagueGame.fixtureView(restarted, host, oldFixtures[0].id).fixture.result, oldFixtures[0].result);
  assert.equal(seasonTwo.schedule.filter(({ kind }) => kind === 'league').length, 24);
  assert.equal(seasonTwo.schedule.filter(({ kind }) => kind === 'cup').length, 7);
  assert.ok(seasonTwo.schedule.every(({ id, result }) => id.startsWith('2-') && !result));
  assert.equal(leagueGame.advanceDue(restarted, endsAt + day), false);
});

test('the published season stays fixed while a newcomer waits and seats open at rollover', () => {
  const league = start();
  fill(league);
  const { rolloverAt } = leagueGame.foundingCalendar(league);
  assert.equal(leagueGame.advanceDue(league, rolloverAt), true);
  const published = structuredClone(league.career.fixtures);
  league.founding.waitlist = [{ managerId: 'on-deck', clubId: 'founding-on-deck', clubName: 'Waiting XI', displayName: 'Waiting' }];
  assert.deepEqual(league.career.fixtures, published);
  assert.throws(() => leagueGame.view(league, 'on-deck'), /Join this league/);

  const seasonTwoClose = leagueGame.foundingCalendar(league).endsAt;
  assert.equal(leagueGame.advanceDue(league, seasonTwoClose), true);
  const settled = leagueGame.view(league, host);
  assert.equal(settled.schedule.filter(({ result }) => result).length, 31);
  const relegated = settled.standings.T20[0].rows.at(-1).teamId;
  const promoted = settled.standings.T20[1].rows[0].teamId;
  assert.equal(leagueGame.advanceDue(league, seasonTwoClose + day), true);
  const seasonThree = leagueGame.view(league, 'on-deck');
  assert.equal(seasonThree.season, 3);
  assert.equal(seasonThree.club.name, 'Waiting XI');
  assert.equal(seasonThree.club.division, 2);
  assert.equal(seasonThree.squad.length, 16);
  assert.equal(seasonThree.club.budget, 1_500_000);
  assert.deepEqual(seasonThree.founding.divisionChanges, [
    { clubId: promoted, from: 2, to: 1, reason: 'promotion' },
    { clubId: relegated, from: 1, to: 2, reason: 'relegation' },
    { clubId: 'founding-on-deck', from: null, to: 2, reason: 'joined' },
  ]);
  assert.deepEqual(league.founding.waitlist, []);
  assert.equal(seasonThree.archives.length, 2);
  assert.deepEqual(seasonThree.standings.T20.map(({ division, rows }) => [division, rows.length]), [[1, 4], [2, 5]]);
  const regular = seasonThree.schedule.filter(({ kind }) => kind === 'league');
  assert.equal(regular.filter(({ division }) => division === 2).length, 10);
  assert.equal(regular.filter(({ homeId, awayId }) => [homeId, awayId].includes(seasonThree.clubId)).length, 4);
  assert.ok(seasonThree.schedule.filter(({ kind, stage }) => kind === 'cup' && stage === 'quarterfinal')
    .every(({ homeId, awayId }) => ![homeId, awayId].includes(seasonThree.clubId)));
  assert.ok(regular.every(({ division, homeId, awayId }) =>
    [homeId, awayId].every((id) => seasonThree.clubs.find(club => club.id === id).division === division)));
});
