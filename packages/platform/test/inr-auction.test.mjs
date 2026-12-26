import assert from "node:assert/strict";
import test from "node:test";
import leagueGame from "../../../league.js";
import offlineAuction from "../../../auction.js";

const careerModel = globalThis.CricketCareer;
const openedAt = Date.UTC(2027, 0, 4, 12);
const inrRules = { minimum: 25_000, maximum: 300_000, increment: 2_500 };
const legacyRules = { minimum: 250, maximum: 100_000, increment: 250 };

function sharedMarket(production) {
  const [firstClub, secondClub] = leagueGame.catalog();
  const league = leagueGame.create({
    name: "Auction Test", seed: 7634, production, now: openedAt,
    managerId: "first", displayName: "First Manager", clubId: firstClub.id,
  });
  leagueGame.join(league, {
    managerId: "second", displayName: "Second Manager", clubId: secondClub.id, now: openedAt,
  });
  leagueGame.act(league, "first", { action: "start-league" }, openedAt);
  leagueGame.act(league, "first", { action: "auction-open" }, openedAt);
  return league;
}

function placeBid(league, managerId, lotId, amount, now) {
  leagueGame.act(league, managerId, { action: "auction-bid", value: { lotId, amount } }, now);
}

test("an INR shared auction reserves funds and posts the winning bid once at expiry", () => {
  const league = sharedMarket(true);
  const before = leagueGame.view(league, "first", openedAt);
  const [lot] = before.auction.lots;
  const player = careerModel.getPlayer(league.career, lot.playerId);
  const winningAmount = lot.reserve + inrRules.increment;
  const secondClubId = league.members.second.clubId;
  const buyer = careerModel.getClub(league.career, secondClubId);
  const buyerBudget = buyer.budget;

  assert.deepEqual(before.auction.reserveRules, inrRules);
  assert.equal(lot.reserve, Math.max(inrRules.minimum, Math.min(inrRules.maximum,
    Math.round(careerModel.inrPlayerValuation(player) * 0.75 / inrRules.increment) * inrRules.increment)));
  assert.equal(lot.increment, inrRules.increment);
  assert.throws(() => placeBid(league, "first", lot.id, lot.reserve + 250, openedAt + 1), /₹2,500 increments/);
  placeBid(league, "first", lot.id, lot.reserve, openedAt + 2);
  placeBid(league, "second", lot.id, winningAmount, openedAt + 3);
  assert.equal(leagueGame.view(league, "first", openedAt + 3).auction.committed, 0);
  const leading = leagueGame.view(league, "second", openedAt + 3);
  assert.equal(leading.auction.committed, winningAmount);
  assert.equal(leading.auction.available, buyerBudget - winningAmount);
  assert.equal(buyer.budget, buyerBudget);

  const resumed = JSON.parse(JSON.stringify(league));
  assert(leagueGame.advanceDue(resumed, lot.closesAt));
  const buyerAfter = careerModel.getClub(resumed.career, secondClubId);
  assert.equal(buyerAfter.budget, buyerBudget - winningAmount);
  assert.ok(buyerAfter.roster.includes(lot.playerId));
  assert.ok(!resumed.career.freeAgents.includes(lot.playerId));
  assert.equal(resumed.auction.lots[0].settledAt, lot.closesAt);
  assert.equal(resumed.auction.lots[0].winnerId, secondClubId);
  assert.equal(leagueGame.view(resumed, "second", lot.closesAt).auction.committed, 0);
  assert.equal(leagueGame.advanceDue(resumed, lot.closesAt + 1), false);
  assert.deepEqual(resumed.career.ledger.filter(({ clubId, category }) => clubId === secondClubId && category === "Transfers")
    .map(({ amount }) => amount), [-winningAmount]);
});

test("a shared auction saved on the legacy economy keeps its reserve and ₹250 increment", () => {
  const league = sharedMarket(false);
  const [original] = league.auction.lots;
  const resumed = JSON.parse(JSON.stringify(league));
  const before = leagueGame.view(resumed, "first", openedAt);
  assert.deepEqual(before.auction.reserveRules, legacyRules);
  assert.equal(before.auction.lots[0].reserve, original.reserve);
  assert.equal(before.auction.lots[0].increment, legacyRules.increment);
  assert.equal(resumed.auction.reserveRules, undefined);

  placeBid(resumed, "first", original.id, original.reserve, openedAt + 1);
  const secondView = leagueGame.view(resumed, "second", openedAt + 1);
  assert.equal(secondView.auction.lots[0].minBid, original.reserve + legacyRules.increment);
  placeBid(resumed, "second", original.id, original.reserve + legacyRules.increment, openedAt + 2);
  assert.equal(resumed.auction.lots[0].price, original.reserve + legacyRules.increment);
});

test("offline AI bids against the INR valuation in the saved market increments", () => {
  const career = careerModel.createCareer(7634, { production: true });
  careerModel.selectClub(career, career.teams[0].id);
  assert.deepEqual(offlineAuction.reserveRulesFor(career), inrRules);
  offlineAuction.create(career);
  const resumed = JSON.parse(JSON.stringify(career));
  const active = offlineAuction.currentLot(resumed);
  const player = careerModel.getPlayer(resumed, active.playerId);
  assert.equal(active.estimate, careerModel.inrPlayerValuation(player));
  assert.equal(active.increment, inrRules.increment);
  assert.equal(active.reserve % inrRules.increment, 0);
  assert.ok(active.reserve >= inrRules.minimum && active.reserve <= inrRules.maximum);
  assert.throws(() => offlineAuction.bid(resumed, active.reserve + 250, active.id), /₹2,500 increments/);

  const settled = offlineAuction.pass(resumed, active.id);
  assert.equal(settled.status, "sold");
  assert.ok(settled.history.every(({ amount }, index) => amount === active.reserve + index * inrRules.increment));
  assert.equal(resumed.ledger.find(({ clubId, category }) => clubId === settled.bidderId && category === "Transfers").amount, -settled.bid);
});
