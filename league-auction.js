"use strict";

require("./career.js");

const model = globalThis.CricketCareer;
const reserveRules = Object.freeze({ minimum: 250, maximum: 100_000, increment: 250 });
const defaultLotMs = 5 * 60_000;
const extensionMs = 60_000;
const maximumLots = 24;
const minimumSquad = 11;
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

function activeLots(league) {
  return league.auction?.lots.filter(lot => lot.state === "open") ?? [];
}

function isOpen(league) {
  return activeLots(league).length > 0;
}

function isListed(league, playerId) {
  return activeLots(league).some(lot => lot.playerId === playerId);
}

function lotDuration(league) {
  const value = league.auctionLotMs;
  return Number.isSafeInteger(value) && value > 0 && value <= defaultLotMs ? value : defaultLotMs;
}

function inCurrentRound(league, market = league.auction) {
  return market?.season === league.career.season && market.round === league.career.round;
}

function marketRules(market) {
  return market?.reserveRules ?? reserveRules;
}

function reserveRulesFor(league) {
  if (inCurrentRound(league)) return marketRules(league.auction);
  return model.usesInrEconomy(league.career) ? model.inrAuctionRules : reserveRules;
}

function windowIsOpen(league, now) {
  const market = league.auction;
  return league.phase === "running" && inCurrentRound(league, market)
    && market.closedAt == null && now < market.windowEndsAt;
}

function enoughTime(league, now) {
  const minimum = Math.min(extensionMs, lotDuration(league));
  return league.phase === "running" && league.round?.deadlineAt - now >= minimum;
}

function isManaged(league, clubId) {
  return typeof clubId === "string" && Object.values(league.members).some(member => member.clubId === clubId);
}

function availableClub(league, clubId) {
  return isManaged(league, clubId) ? model.getClub(league.career, clubId) : null;
}

function requireClub(league, clubId) {
  const club = availableClub(league, clubId);
  if (!club) throw new Error("Only a manager in this league can use the auction.");
  return club;
}

function committed(league, clubId, exceptLotId = null) {
  let amount = 0;
  let slots = 0;
  for (const lot of activeLots(league)) {
    if (lot.bidderId !== clubId || lot.id === exceptLotId) continue;
    amount += lot.price;
    slots++;
  }
  return { amount, slots };
}

function suggestedReserve(player, sellerId, rules) {
  const factor = sellerId === null ? 0.75 : 0.95;
  const valuation = rules === reserveRules ? model.signingFee(player) : model.inrPlayerValuation(player);
  const estimate = Math.round(valuation * factor / rules.increment) * rules.increment;
  return Math.max(rules.minimum, Math.min(rules.maximum, estimate));
}

function validReserve(amount, { minimum, maximum, increment }) {
  return Number.isSafeInteger(amount) && amount >= minimum && amount <= maximum && amount % increment === 0;
}

function protectedLineup(club, playerId) {
  return Object.values(club.lineups).some(lineup => lineup.includes(playerId));
}

function selectedForRound(league, clubId, playerId) {
  const matches = Object.values(league.round?.matches ?? {});
  return matches.some(({ match, prepared }) => {
    const fixture = match ?? prepared;
    return [fixture?.home, fixture?.away].some(side =>
      side?.id === clubId && side.players.some(player => player.id === playerId));
  });
}

function canSpare(league, club, outgoingIds) {
  const remaining = model.getSquad(league.career, club.id).filter(player => !outgoingIds.has(player.id));
  return remaining.length >= minimumSquad
    && remaining.some(player => player.role === "Wicketkeeper")
    && remaining.filter(player => player.role === "Bowler" || player.role === "All-rounder").length >= 5;
}

function listProblem(league, club, playerId) {
  if (!club.roster.includes(playerId) || !model.getPlayer(league.career, playerId)) {
    return "Choose a player from your squad.";
  }
  if (league.auction.lots.some(lot => lot.playerId === playerId && lot.state !== "withdrawn")) {
    return "This player has already appeared in this auction.";
  }
  if (protectedLineup(club, playerId)) return "Remove this player from all playing XIs before listing them.";
  if (selectedForRound(league, club.id, playerId)) return "This player is already taking part in this round.";
  const outgoing = new Set(activeLots(league).filter(lot => lot.sellerId === club.id).map(lot => lot.playerId));
  outgoing.add(playerId);
  if (!canSpare(league, club, outgoing)) return "Keep eleven players with a wicketkeeper and five bowling options.";
  return null;
}

function assertReservations(league) {
  const lots = activeLots(league);
  if (!lots.length) return;
  const seen = new Set();
  for (const lot of lots) {
    const { playerId, sellerId, bidderId, price } = lot;
    const owner = league.career.teams.find(club => club.roster.includes(playerId));
    if (seen.has(playerId) || !model.getPlayer(league.career, playerId)
        || (sellerId === null ? owner || !league.career.freeAgents.includes(playerId) : owner?.id !== sellerId)) {
      throw new Error("Withdraw the auction listing before changing the player's club.");
    }
    seen.add(playerId);
    if (sellerId !== null && (protectedLineup(owner, playerId) || selectedForRound(league, sellerId, playerId))) {
      throw new Error("Withdraw this player from the auction before adding them to a playing XI.");
    }
    if (bidderId !== null && (bidderId === sellerId || !availableClub(league, bidderId) || !Number.isSafeInteger(price) || price < lot.reserve)) {
      throw new Error("An auction bid is no longer eligible.");
    }
  }
  for (const club of league.career.teams) {
    const incoming = committed(league, club.id);
    if (incoming.amount && incoming.amount > club.budget) {
      throw new Error("Your leading auction bids reserve funds. Wait for them to settle or be outbid.");
    }
    if (incoming.slots && club.roster.length + incoming.slots > model.maxSquad) {
      throw new Error("Your leading auction bids reserve places in the squad.");
    }
    const outgoing = new Set(lots.filter(lot => lot.sellerId === club.id).map(lot => lot.playerId));
    if (outgoing.size && !canSpare(league, club, outgoing)) {
      throw new Error("This move would leave too few players available if your auction listings sell.");
    }
  }
}

function makeLot(league, market, playerId, sellerId, reserve, now) {
  const duration = lotDuration(league);
  return {
    id: `${market.season}-${market.round}-${market.lots.length + 1}`,
    playerId,
    sellerId,
    reserve,
    state: "open",
    closesAt: Math.min(market.windowEndsAt, now + duration),
    hardClosesAt: Math.min(market.windowEndsAt, now + duration * 2),
    price: null,
    bidderId: null,
    winnerId: null,
    bids: [],
    settledAt: null,
  };
}

function nextDueAt(league) {
  const market = league.auction;
  if (!market || market.closedAt != null) return null;
  return Math.min(market.windowEndsAt, ...activeLots(league).map(lot => lot.closesAt));
}

function openMarket(league, now) {
  if (!enoughTime(league, now)) throw new Error("There is too little time left in this round to open an auction.");
  if (isOpen(league) || inCurrentRound(league)) throw new Error("The auction has already opened this round.");
  const { career } = league;
  const rules = reserveRulesFor(league);
  const market = {
    season: career.season,
    round: career.round,
    openedAt: now,
    windowEndsAt: league.round.deadlineAt,
    closedAt: null,
    lots: [],
    ...(rules === reserveRules ? {} : { reserveRules: { ...rules } }),
  };
  const freeAgents = model.getFreeAgents(career);
  const start = ((career.round - 1) * 5 + (career.season - 1) * 7) % Math.max(1, freeAgents.length);
  const offers = [...freeAgents.slice(start), ...freeAgents.slice(0, start)].slice(0, 5);
  for (const player of offers) {
    market.lots.push(makeLot(league, market, player.id, null, suggestedReserve(player, null, rules), now));
  }
  league.auction = market;
}

function listPlayer(league, club, value, now) {
  const playerId = value.playerId;
  if (!windowIsOpen(league, now) || !enoughTime(league, now)) throw new Error("There is too little time left to list a player.");
  if (league.auction.lots.length >= maximumLots) throw new Error("The auction list is full for this round.");
  const problem = listProblem(league, club, playerId);
  if (problem) throw new Error(problem);
  const player = model.getPlayer(league.career, playerId);
  const rules = marketRules(league.auction);
  const reserve = value.reserve ?? suggestedReserve(player, club.id, rules);
  if (!validReserve(reserve, rules)) {
    throw new Error(`Enter a reserve from ${currency.format(rules.minimum)} to ${currency.format(rules.maximum)} in ${currency.format(rules.increment)} increments.`);
  }
  const lot = makeLot(league, league.auction, playerId, club.id, reserve, now);
  league.auction.lots.push(lot);
}

function findOpenLot(league, lotId, now) {
  const lot = league.auction?.lots.find(item => item.id === lotId);
  if (!windowIsOpen(league, now) || lot?.state !== "open" || now >= lot.closesAt) {
    throw new Error("This lot has closed.");
  }
  return lot;
}

function minimumBid(lot, increment) {
  return lot.price === null ? lot.reserve : lot.price + increment;
}

function bidProblem(league, club, lot, amount) {
  if (lot.sellerId === club.id) return "You cannot bid on your own player.";
  if (lot.bidderId === club.id) return "Your club already leads the bidding.";
  const { increment } = marketRules(league.auction);
  if (!Number.isSafeInteger(amount) || amount < minimumBid(lot, increment) || amount % increment !== 0) {
    return `Meet the current minimum bid in ${currency.format(increment)} increments.`;
  }
  const reserved = committed(league, club.id, lot.id);
  if (amount > club.budget - reserved.amount) return "Your club has insufficient uncommitted funds for this bid.";
  if (club.roster.length + reserved.slots >= model.maxSquad) return "Your club has no available squad slot for this bid.";
  return null;
}

function placeBid(league, club, value, now) {
  const lot = findOpenLot(league, value.lotId, now);
  const problem = bidProblem(league, club, lot, value.amount);
  if (problem) throw new Error(problem);
  const extension = Math.min(extensionMs, lotDuration(league));
  lot.price = value.amount;
  lot.bidderId = club.id;
  lot.closesAt = Math.max(lot.closesAt, Math.min(now + extension, lot.hardClosesAt));
  lot.bids.push({ clubId: club.id, amount: value.amount, at: now });
}

function withdraw(league, club, lotId, now) {
  const lot = findOpenLot(league, lotId, now);
  if (lot.sellerId !== club.id || lot.bidderId !== null) throw new Error("Only your own listing without a bid can be withdrawn.");
  lot.state = "withdrawn";
  lot.settledAt = now;
}

function readValue(value, properties) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !properties.includes(key))) {
    throw new Error("Invalid auction command.");
  }
  return value;
}

function readId(id) {
  if (typeof id !== "string" || !id || id.length > 64) throw new Error("Choose an auction player or lot.");
  return id;
}

function apply(league, clubId, command, now) {
  const club = requireClub(league, clubId);
  const { action, value } = command;
  switch (action) {
    case "auction-open":
      if (value != null && value !== "") readValue(value, []);
      return openMarket(league, now);
    case "auction-list": {
      const listing = readValue(value, ["playerId", "reserve"]);
      readId(listing.playerId);
      return listPlayer(league, club, listing, now);
    }
    case "auction-bid": {
      const bid = readValue(value, ["lotId", "amount"]);
      readId(bid.lotId);
      return placeBid(league, club, bid, now);
    }
    case "auction-withdraw": {
      const listing = readValue(value, ["lotId"]);
      return withdraw(league, club, readId(listing.lotId), now);
    }
    default:
      throw new Error("Unknown auction action.");
  }
}

function advance(league, now) {
  const market = league.auction;
  if (!market || market.closedAt != null || now < nextDueAt(league)) return false;
  const due = activeLots(league).filter(lot => lot.closesAt <= now).sort((a, b) => a.closesAt - b.closesAt);
  if (due.length) assertReservations(league);
  for (const lot of due) {
    if (lot.bidderId === null) {
      lot.state = "unsold";
    } else {
      model.settleAuction(league.career, { playerId: lot.playerId, sellerId: lot.sellerId, winnerId: lot.bidderId, fee: lot.price });
      lot.state = "sold";
      lot.winnerId = lot.bidderId;
    }
    lot.settledAt = lot.closesAt;
  }
  if (now >= market.windowEndsAt) market.closedAt = market.windowEndsAt;
  return due.length > 0 || market.closedAt != null;
}

function close(league, now) {
  const market = league.auction;
  if (!market || market.closedAt != null) return false;
  if (activeLots(league).some(lot => now < lot.closesAt)) throw new Error("Wait for the auction lots to close.");
  advance(league, now);
  market.closedAt ??= now;
  return true;
}

function describeLot(league, lot, club, marketOpen, now) {
  const player = model.getPlayer(league.career, lot.playerId);
  const { increment } = marketRules(league.auction);
  const live = marketOpen && lot.state === "open" && now < lot.closesAt;
  const minBid = live ? minimumBid(lot, increment) : null;
  const bidReason = live && club ? bidProblem(league, club, lot, minBid) : null;
  return {
    id: lot.id, playerId: lot.playerId, playerName: player?.name ?? "Player",
    role: player?.role ?? "", age: player?.age ?? null, wage: player?.wage ?? null,
    batting: player?.batting ?? null, bowling: player?.bowling ?? null,
    sellerId: lot.sellerId, reserve: lot.reserve, increment,
    closesAt: lot.closesAt, state: lot.state, price: lot.price,
    bidderId: lot.bidderId, winnerId: lot.winnerId, minBid, bidReason,
    canBid: Boolean(live && club && !bidReason),
    canWithdraw: Boolean(live && club?.id === lot.sellerId && lot.bidderId === null),
    bids: lot.bids.map(bid => ({ clubId: bid.clubId, amount: bid.amount, at: bid.at })),
    settledAt: lot.settledAt,
  };
}

function view(league, clubId, now) {
  const club = availableClub(league, clubId);
  const market = league.auction;
  const rules = reserveRulesFor(league);
  const open = windowIsOpen(league, now);
  const enough = enoughTime(league, now);
  const reserve = club ? committed(league, club.id) : { amount: 0, slots: 0 };
  const listable = club && open && enough && market.lots.length < maximumLots
    ? model.getSquad(league.career, club.id).filter(player => listProblem(league, club, player.id) === null)
      .map(player => ({
        playerId: player.id, playerName: player.name, role: player.role, age: player.age,
        wage: player.wage, reserve: suggestedReserve(player, club.id, rules),
      }))
    : [];
  return {
    open, canOpen: Boolean(club && enough && !isOpen(league) && !inCurrentRound(league)),
    canList: listable.length > 0, hasActiveLots: isOpen(league), windowEndsAt: market?.windowEndsAt ?? null,
    reserveRules: { ...rules },
    season: market?.season ?? null, round: market?.round ?? null,
    lots: market?.lots.map(lot => describeLot(league, lot, club, open, now)) ?? [],
    listable, committed: reserve.amount, committedSlots: reserve.slots, budget: club?.budget ?? null,
    available: club ? Math.max(0, club.budget - reserve.amount) : null,
  };
}

module.exports = { advance, apply, assertReservations, close, committed, isListed, isOpen, nextDueAt, view };
