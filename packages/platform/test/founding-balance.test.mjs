import assert from "node:assert/strict";
import test from "node:test";
import engine from "../../../engine.js";
import "../../../career.js";
import leagueGame from "../../../league.js";

const careerModel = globalThis.CricketCareer;
const grades = ["batting", "bowling", "fielding", "keeping"];

function totals(players) {
  const counts = {};
  const attributes = {};
  for (const player of players) {
    counts[player.role] = (counts[player.role] ?? 0) + 1;
    for (const [group, ratings] of Object.entries(engine.resolvePlayerAttributes(player))) {
      if (group === "consistency") {
        attributes[group] = (attributes[group] ?? 0) + ratings;
        continue;
      }
      for (const [key, value] of Object.entries(ratings)) {
        const label = group + "." + key;
        attributes[label] = (attributes[label] ?? 0) + value;
      }
    }
  }
  return {
    counts,
    attributes,
    grades: grades.map(group => players.map(player => player[group]).sort((a, b) => a - b)),
    ages: players.map(player => player.age).sort((a, b) => a - b),
    potential: players.map(player => player.potential).sort((a, b) => a - b),
    payroll: players.reduce((sum, player) => sum + player.wage, 0),
  };
}

test("all founding squads and opening XIs share equal budgets with distinct player specialties", () => {
  for (const seed of [1, 71381, 2147483646]) {
    const career = careerModel.createCareer(seed, { founding: true, production: true });
    const squads = career.teams.map(club => careerModel.getSquad(career, club.id));
    const elevens = career.teams.map(club => careerModel.getLineup(career, club.id, "T20"));
    const squadBudget = totals(squads[0]);
    const { ages: _ages, ...xiBudget } = totals(elevens[0]);
    for (const [index, club] of career.teams.entries()) {
      assert.equal(club.budget, 1_500_000);
      assert.deepEqual(club.facilities, career.teams[0].facilities);
      assert.equal(squads[index].length, 16);
      assert.equal(elevens[index].length, 11);
      assert.deepEqual(totals(squads[index]), squadBudget);
      const { ages: _xiAges, ...xiTotals } = totals(elevens[index]);
      assert.deepEqual(xiTotals, xiBudget);
      assert.equal(elevens[index].filter(player => player.style.includes("pace")).length, 4);
      assert.equal(elevens[index].filter(player => player.style.includes("spin")).length, 2);
      assert.ok(squads[index].every(player => player.form === 60 && player.fatigue === 0));
    }
    assert.equal(new Set(squads.flat().map(player => player.name)).size, 128);
    assert.equal(new Set(squads.map(squad => JSON.stringify(squad.map(player => player.attributes)))).size, 8);
  }
});

test("founding allocations persist across signup order and use the seeded profile in the engine", () => {
  const clubs = leagueGame.catalog();
  const order = clubs.map(club => club.id);
  function register(ids) {
    const now = Date.UTC(2027, 0, 4, 12);
    const options = { seed: 912, name: "Founding Stakes", production: true, founding: true, now };
    const league = leagueGame.create({ ...options, managerId: "manager-0", displayName: "Playmaker", clubId: ids[0] });
    for (const [index, clubId] of ids.slice(1).entries()) {
      leagueGame.join(league, { now, managerId: "manager-" + (index + 1), displayName: "New manager", clubId });
    }
    return league;
  }
  const first = register(order);
  const reverse = register(order.slice().reverse());
  for (const clubId of order) {
    assert.deepEqual(careerModel.getSquad(first.career, clubId), careerModel.getSquad(reverse.career, clubId));
  }
  const restored = JSON.parse(JSON.stringify(first.career));
  careerModel.hydrateCareer(restored);
  assert.deepEqual(restored, first.career);
  const fixture = restored.fixtures[0];
  const innings = careerModel.createMatch(restored, fixture);
  for (const player of [...innings.home.players, ...innings.away.players]) {
    assert.deepEqual(player.attributes, careerModel.getPlayer(restored, player.id).attributes);
  }
});

test("training improves the explicit founding profile and old save hydration retains legacy squads", () => {
  const newCareer = careerModel.createCareer(1744, { founding: true });
  careerModel.selectClub(newCareer, newCareer.teams[0].id);
  const player = careerModel.getSquad(newCareer)[0];
  const base = player.batting;
  const before = { ...player.attributes.batting };
  careerModel.trainPlayer(newCareer, player.id, "batting");
  assert.equal(player.batting, base + 1);
  for (const [key, value] of Object.entries(before)) assert.equal(player.attributes.batting[key], value + 1);

  const legacy = careerModel.createCareer(1744, { production: true });
  legacy.production.founding = true;
  const restored = JSON.parse(JSON.stringify(legacy));
  careerModel.hydrateCareer(restored);
  assert.deepEqual(restored, legacy);
  assert.ok(careerModel.getSquad(restored, restored.teams[0].id).every(player => !player.attributes));
});

test("early founding managers can prepare their XI while strength changes open for everyone together", () => {
  const clubs = leagueGame.catalog();
  const now = Date.UTC(2027, 0, 4, 12);
  const clubId = clubs[0].id;
  const league = leagueGame.create({
    seed: 912, name: "Founding Stakes", production: true, founding: true, now,
    managerId: "early", displayName: "Early manager", clubId,
  });
  const first = careerModel.getSquad(league.career, clubId)[0];
  const freeAgent = careerModel.getFreeAgents(league.career)[0];
  for (const [action, value] of [
    ["train", { playerId: first.id, focus: "batting" }],
    ["sign", freeAgent.id],
    ["release", first.id],
    ["upgrade", "training"],
    ["promote-youth"],
  ]) {
    assert.throws(
      () => leagueGame.act(league, "early", { action, value }, now),
      { status: 403, message: /when all eight managers have registered/ },
    );
  }
  const playerIds = careerModel.getLineup(league.career, clubId, "T20").map(player => player.id).reverse();
  leagueGame.act(league, "early", { action: "lineup", value: { format: "T20", playerIds } }, now);
  leagueGame.act(league, "early", { action: "orders", value: { format: "T20", battingIntent: "Positive" } }, now);
  const report = leagueGame.act(league, "early", { action: "scout", value: freeAgent.id }, now);
  assert.equal(report.playerId, freeAgent.id);

  for (const [index, club] of clubs.slice(1).entries()) {
    leagueGame.join(league, { now, managerId: "manager-" + index, displayName: "New manager", clubId: club.id });
  }
  const base = first.batting;
  leagueGame.act(league, "early", { action: "train", value: { playerId: first.id, focus: "batting" } }, now);
  assert.equal(first.batting, base + 1);
  const opening = leagueGame.view(league, "early", now);
  assert.equal(opening.phase, "running");
  assert.deepEqual(opening.lineups.T20, playerIds);
  assert.equal(opening.orders.T20.battingIntent, "Positive");
});
