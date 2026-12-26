import assert from 'node:assert/strict';
import test from 'node:test';
import '../../../engine.js';
import '../../../career.js';
import leagueGame from '../../../league.js';

const model = globalThis.CricketCareer;

test('five-tier Founding plan preserves the published calendar and seeds and moves clubs only at rollover', () => {
  const catalog = leagueGame.catalog();
  const now = Date.UTC(2026, 11, 25, 12);
  const league = leagueGame.create({ name: 'Pyramid Cup', seed: 6102, founding: true, production: true, now,
    managerId: 'manager-0', displayName: 'Manager 0', clubId: catalog[0].id });
  for (const [index, { id }] of catalog.slice(1).entries()) {
    leagueGame.join(league, { now, managerId: `manager-${index + 1}`, displayName: `Manager ${index + 1}`, clubId: id });
  }

  const anchor = catalog[7].id;
  const isBowler = player => player.role === 'Bowler' || player.role === 'All-rounder';
  const startingXI = model.getLineup(league.career, anchor, 'T20');
  const spareKeeper = model.getSquad(league.career, anchor).find(player =>
    player.role === 'Wicketkeeper' && !startingXI.includes(player));
  const changed = startingXI.map(player => player.role === 'All-rounder' && player === startingXI.find(row => row.role === 'All-rounder') ? spareKeeper.id : player.id);
  leagueGame.act(league, 'manager-7', { action: 'lineup', value: { format: 'T20', playerIds: changed } }, now);
  assert.equal(model.getLineup(league.career, anchor, 'T20').filter(isBowler).length, 5);
  const original = structuredClone(league);
  leagueGame.planFoundingPyramid(league, anchor);
  const withoutPlan = structuredClone(league);
  delete withoutPlan.founding.pyramid;
  assert.deepEqual(withoutPlan, original);
  assert.equal(leagueGame.view(league, 'manager-7', now).nextTier, 4);
  assert.equal(leagueGame.foundingEntry(league).division, 5);
  assert.equal(leagueGame.foundingEntry(league).capacity, 4);

  const snapshot = JSON.parse(JSON.stringify(league));
  const firstRollover = leagueGame.foundingCalendar(snapshot).rolloverAt;
  assert(leagueGame.advanceDue(snapshot, firstRollover - 1));
  assert.equal(snapshot.career.season, 1);
  assert.equal(snapshot.career.teams.length, 8);
  assert.deepEqual(model.getClub(snapshot.career, anchor).lineups.T20, changed);
  assert(snapshot.career.fixtures.every(fixture => fixture.result));
  const completed = structuredClone(snapshot.career.fixtures);
  const playerWages = snapshot.career.players.map(({ id, wage }) => [id, wage]);

  assert(leagueGame.advanceDue(snapshot, firstRollover));
  assert.equal(snapshot.career.season, 2);
  assert.deepEqual(snapshot.career.archives[0].fixtures, completed);
  assert.deepEqual(snapshot.career.players.slice(0, playerWages.length).map(({ id, wage }) => [id, wage]), playerWages);
  assert.equal(model.getClub(snapshot.career, anchor).division, 4);
  const seededXI = model.getLineup(snapshot.career, anchor, 'T20');
  assert.equal(seededXI.filter(isBowler).length, 6);
  assert.deepEqual(snapshot.founding.lineups[anchor], seededXI.map(player => player.id));
  const state = leagueGame.view(snapshot, 'manager-7', firstRollover);
  assert.equal(state.founding.pyramid.active, true);
  assert.deepEqual(state.standings.T20.map(({ division, rows }) => [division, rows.length]), [[1, 8], [2, 8], [3, 8], [4, 8], [5, 8]]);
  const strength = Object.values(state.founding.pyramid.strengths);
  assert.equal(strength.length, 5);
  assert(strength.every((value, index) => index === 0 || value < strength[index - 1]));
  assert.equal(state.schedule.filter(fixture => fixture.kind === 'league').length, 140);
  assert.equal(state.schedule.filter(fixture => fixture.kind === 'cup').length, 7);
  assert(state.schedule.filter(fixture => fixture.kind === 'league').every(fixture =>
    model.getClub(snapshot.career, fixture.homeId).division === fixture.division &&
    model.getClub(snapshot.career, fixture.awayId).division === fixture.division));

  snapshot.founding.waitlist = [{ managerId: 'new-manager', clubName: 'Future XI', displayName: 'New Manager' }];
  const secondRollover = leagueGame.foundingCalendar(snapshot).rolloverAt;
  assert(leagueGame.advanceDue(snapshot, secondRollover - 1));
  const final = leagueGame.view(snapshot, 'manager-7', secondRollover - 1).standings.T20;
  const expected = final.flatMap(({ division, rows }) => rows.map(({ teamId }, position) => [
    teamId, position === 0 && division > 1 ? division - 1 : position === rows.length - 1 && division < 5 ? division + 1 : division,
  ]));
  assert(leagueGame.advanceDue(snapshot, secondRollover));
  assert.equal(snapshot.career.season, 3);
  assert(expected.every(([id, tier]) => model.getClub(snapshot.career, id).division === tier));
  const movements = snapshot.founding.divisionChanges;
  assert.equal(movements.filter(({ reason }) => reason === 'promotion').length, 4);
  assert.equal(movements.filter(({ reason }) => reason === 'relegation').length, 4);
  assert.equal(movements.filter(({ reason }) => reason === 'retained').length, 32);
  const newcomer = leagueGame.view(snapshot, 'new-manager', secondRollover);
  assert.equal(newcomer.club.division, 5);
  assert.equal(newcomer.club.budget, 1_500_000);
  assert.equal(model.foundingClubStrength(snapshot.career, newcomer.club.id), strength[4]);
});
