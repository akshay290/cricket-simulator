import assert from "node:assert/strict";
import test from "node:test";
import engine from "../../../engine.js";
import "../../../career.js";
import leagueGame from "../../../league.js";

const careerModel = globalThis.CricketCareer;
const version = match => match.engineVersion ?? "v1";

function managedCareer(seed, production = false) {
  const career = careerModel.createCareer(seed, { production });
  careerModel.selectClub(career, career.teams[0].id);
  return career;
}

test("production activates the next fixture without changing a saved in-progress match or its economy", () => {
  const career = managedCareer(18044);
  const club = careerModel.getClub(career);
  const original = careerModel.createMatch(career);
  engine.playOver(original);
  const savedCareer = JSON.parse(JSON.stringify(career));
  const savedMatch = JSON.parse(JSON.stringify(original));

  careerModel.hydrateCareer(savedCareer);
  careerModel.enableProduction(savedCareer);
  assert.equal(careerModel.getClub(savedCareer).budget, club.budget);
  assert.equal(careerModel.financialOverview(savedCareer).production, false);
  assert.equal(careerModel.financialOverview(savedCareer).effectiveSeason, 2);

  engine.simulate(original);
  engine.simulate(savedMatch);
  assert.equal(version(savedMatch), "v1");
  assert.deepEqual(savedMatch, JSON.parse(JSON.stringify(original)));
  careerModel.playRound(savedCareer, savedMatch);
  assert.equal(savedCareer.round, 2);
  assert.equal(version(careerModel.createMatch(savedCareer)), "v2");
});

test("production posts one matchweek payroll and distribution for every club, including a bye", () => {
  const career = managedCareer(9871, true);
  const club = careerModel.getClub(career);
  const first = careerModel.getNextFixture(career);
  const omitted = careerModel.getRoundFixtures(career).find(fixture => fixture.id !== first.id);
  career.fixtures = career.fixtures.filter(fixture => fixture.id !== omitted.id);
  const away = careerModel.getClub(career, omitted.awayId);
  const byeForecast = careerModel.financialOverview(career, away.id);
  assert.equal(club.budget, 1_500_000);
  assert.equal(careerModel.usesInrEconomy(career), true);
  assert.equal(byeForecast.production, true);

  const actual = careerModel.createMatch(career);
  assert.equal(version(actual), "v2");
  assert.equal(typeof actual.pitchProfile.grip, "number");
  engine.simulate(actual);
  careerModel.playRound(career, actual);
  assert.throws(() => careerModel.playRound(career, actual), /current fixture/i);
  assert.equal(career.round, 2);

  const firstWeek = career.ledger.filter(row => row.season === 1 && row.round === 1);
  assert.equal(new Set(firstWeek.map(row => row.source)).size, firstWeek.length);
  assert(firstWeek.every(row => row.amountPence === row.amount * 100));
  const byeWeek = firstWeek.filter(row => row.clubId === away.id);
  assert.equal(byeWeek.filter(row => row.category === "Wages").length, 1);
  assert.equal(byeWeek.filter(row => row.category === "Tickets").length, 0);
  assert.equal(byeWeek.reduce((sum, row) => sum + row.amount, 0), byeForecast.projectedNet);
  const homeWeek = firstWeek.filter(row => row.clubId === first.homeId);
  assert.equal(homeWeek.filter(row => row.category === "Tickets").length, 1);
  assert.equal(homeWeek.filter(row => row.category === "Sponsorship").length, 1);
  assert.equal(homeWeek.find(row => row.category === "Sponsorship").amount, 92_000);
  assert.equal(homeWeek.find(row => row.label === "League distribution").amount, 30_000);
  assert.match(homeWeek.find(row => row.category === "Tickets").label, /paid × ₹/);
});

test("saved production careers without an INR profile keep their existing wages and cash rules", () => {
  const career = managedCareer(18044);
  career.production = { engineVersion: "v2", economySeason: 1 };
  for (const club of career.teams) club.budget = 250_000;
  const saved = JSON.parse(JSON.stringify(career));
  careerModel.hydrateCareer(saved);
  careerModel.enableProduction(saved);
  const club = careerModel.getClub(saved);
  assert.equal(careerModel.usesInrEconomy(saved), false);
  assert.equal(club.budget, 250_000);
  const salary = careerModel.getSquad(career).reduce((total, player) => total + player.wage, 0);
  const before = careerModel.financialOverview(saved);
  careerModel.playRound(saved, engine.simulate(careerModel.createMatch(saved)));
  const ledger = saved.ledger.filter(row => row.clubId === club.id);
  assert.equal(ledger.find(row => row.category === "Wages").amount, -salary);
  assert.equal(ledger.find(row => row.category === "Sponsorship").amount, 8_000);
  assert.equal(ledger.find(row => row.label === "League distribution").amount, 18_000);
  assert.equal(club.budget, 250_000 + before.projectedNet);
});

test("a production league locks orders, starts its frozen match, and settles after its deadline", () => {
  const now = 1_800_000_000_000;
  const clubId = leagueGame.catalog()[0].id;
  const league = leagueGame.create({
    name: "Fixture Test", seed: 35353, roundHours: 1, managerId: "host", displayName: "Manager", clubId, now, production: true,
  });
  leagueGame.act(league, "host", { action: "start-league" }, now);
  const before = leagueGame.view(league, "host", now);
  assert.equal(before.matchweek.phase, "OPEN");
  const { orderLockAt, kickoffAt } = before.matchweek;
  assert.equal(leagueGame.nextDueAt(league), orderLockAt);
  assert(orderLockAt < kickoffAt && kickoffAt < before.deadlineAt);

  assert(leagueGame.advanceDue(league, orderLockAt));
  const locked = leagueGame.view(league, "host", orderLockAt);
  assert.equal(locked.matchweek.phase, "ORDERS_LOCKED");
  assert.equal(locked.match, null);
  assert.throws(() => leagueGame.act(league, "host", {
    action: "orders", value: { format: before.fixture.format, battingIntent: "Aggressive" },
  }, orderLockAt), /locked/i);

  const opponent = before.fixture.homeId === clubId ? before.fixture.awayId : before.fixture.homeId;
  leagueGame.join(league, { managerId: "late", displayName: "Late manager", clubId: opponent, now: orderLockAt + 1 });
  const restored = JSON.parse(JSON.stringify(league));
  assert(leagueGame.advanceDue(restored, kickoffAt));
  const live = leagueGame.view(restored, "host", kickoffAt);
  assert.equal(live.matchweek.phase, "LIVE");
  assert.equal(version(live.match), "v2");
  assert.deepEqual(new Set(live.match.humanTeamIds), new Set([clubId, opponent]));
  assert.equal(live.match.innings[0].balls, 0);
  const otherView = leagueGame.view(restored, "late", kickoffAt);
  const batter = live.match.innings[0].teamId === clubId ? live : otherView;
  const bowler = batter === live ? otherView : live;
  assert.equal(typeof batter.match.innings[0].battingIntent, "string");
  assert.equal(bowler.match.innings[0].battingIntent, undefined);
  assert.equal(batter.match.innings[0].nextBowlerId, undefined);
  assert(leagueGame.advanceDue(restored, before.deadlineAt));
  const settled = leagueGame.view(restored, "host", before.deadlineAt);
  assert.equal(settled.round, 2);
  assert.equal(settled.lastMatchweek.phase, "SETTLED");
  assert(settled.schedule.find(fixture => fixture.id === before.fixture.id).result);
  assert.equal(settled.ledger.filter(row => row.category === "Wages" && row.round === 1).length, 1);
});

test("new T20 league and cup matches pin calibration and prepared matches keep older profiles", () => {
  const now = Date.UTC(2027, 0, 4, 12);
  const clubs = leagueGame.catalog();
  const league = leagueGame.create({
    name: "Calibration Test", seed: 35353, managerId: "manager-0", displayName: "Manager 0",
    clubId: clubs[0].id, now, founding: true, production: true,
  });
  for (const [index, club] of clubs.entries()) {
    if (index === 0) continue;
    leagueGame.join(league, { managerId: "manager-" + index, displayName: "Manager " + index, clubId: club.id, now });
  }
  const [fixture, olderCalibratedFixture, otherFixture] = careerModel.getRoundFixtures(league.career);
  const dates = ({ id, orderLockAt, kickoffAt }) => ({ id, orderLockAt, kickoffAt });
  const schedule = league.career.fixtures.map(dates);
  const reference = engine.T20_LEAGUE_CALIBRATION;
  assert(leagueGame.advanceDue(league, fixture.orderLockAt));
  const { prepared } = league.round.matches[fixture.id];
  assert.deepEqual(prepared.t20Calibration, reference);
  assert.notEqual(prepared.t20Calibration.settings, reference.settings);

  const restarted = JSON.parse(JSON.stringify(league));
  const uncalibrated = restarted.round.matches[fixture.id].prepared;
  delete uncalibrated.t20Calibration;
  const expected = careerModel.recordResult(restarted.career, fixture, engine.simulate(structuredClone(uncalibrated)));
  const olderCalibrated = restarted.round.matches[olderCalibratedFixture.id].prepared;
  olderCalibrated.t20Calibration = structuredClone(engine.T20_LEAGUE_CALIBRATION_V1);
  const expectedV1 = careerModel.recordResult(restarted.career, olderCalibratedFixture,
    engine.simulate(structuredClone(olderCalibrated)));
  const resultFor = ({ id }) => restarted.career.fixtures.find(fixture => fixture.id === id).result;
  assert(leagueGame.advanceDue(restarted, fixture.kickoffAt));
  assert.equal(resultFor(fixture), null);
  assert(leagueGame.advanceDue(restarted, leagueGame.nextDueAt(restarted)));
  assert.deepEqual(resultFor(fixture), expected);
  assert.equal(resultFor(fixture).t20CalibrationVersion, undefined);
  assert.deepEqual(resultFor(olderCalibratedFixture), expectedV1);
  assert.equal(resultFor(olderCalibratedFixture).t20CalibrationVersion, engine.T20_LEAGUE_CALIBRATION_V1.version);
  assert.equal(resultFor(otherFixture).t20CalibrationVersion, reference.version);
  assert(leagueGame.advanceDue(restarted, restarted.founding.endsAt - 1));
  assert.deepEqual(resultFor(fixture), expected);
  assert.deepEqual(restarted.career.fixtures.map(dates), schedule);
  const cup = restarted.career.fixtures.filter(({ kind }) => kind === "cup");
  assert.equal(cup.length, 7);
  assert(cup.every(({ result }) => result?.t20CalibrationVersion === reference.version));
});
