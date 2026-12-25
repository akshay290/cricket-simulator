(function initAuction(global) {
  "use strict";

  const minimumSquad = 11;
  const defaultMaxSquad = 21;
  const reserveRules = Object.freeze({ minimum: 250, maximum: 100000, increment: 250 });
  const maximumFreeAgents = 5;
  const maximumRivalPlayers = 3;
  const currency = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  });

  function careerModel() {
    const model = global.CricketCareer;
    if (!model) throw new Error("The career database is unavailable.");
    return model;
  }

  function get(career) {
    return career.auction ?? null;
  }

  function sameRound(career, auction) {
    return auction?.season === career.season && auction.round === career.round;
  }

  function reserveRulesFor(career) {
    const auction = get(career);
    if (sameRound(career, auction)) return auction.reserveRules ?? reserveRules;
    const model = careerModel();
    return model.usesInrEconomy(career) ? model.inrAuctionRules : reserveRules;
  }

  function isOpen(career) {
    const auction = get(career);
    return auction?.status === "open" && sameRound(career, auction) &&
      auction.managedClubId === career.managedClubId;
  }

  function canOpen(career) {
    const model = careerModel();
    return Boolean(career.managedClubId) && !sameRound(career, get(career)) &&
      !model.isSeasonComplete?.(career);
  }

  function currentLot(career) {
    const auction = get(career);
    return isOpen(career) ? auction.lots[auction.lotIndex] ?? null : null;
  }

  function lotIsAvailable(lot) {
    return lot.status === "pending" || lot.status === "open";
  }

  function isListed(career, playerId) {
    return isOpen(career) && get(career).lots.some(
      (lot) => lot.playerId === playerId && lotIsAvailable(lot),
    );
  }

  function transferableReserve(career, club, playerId) {
    if (!club?.roster.includes(playerId) || club.roster.length <= minimumSquad ||
        Object.values(club.lineups).some((lineup) => lineup.includes(playerId))) return false;
    const remaining = careerModel().getSquad(career, club.id).filter((player) => player.id !== playerId);
    return remaining.some((player) => player.role === "Wicketkeeper") &&
      remaining.filter((player) => player.role === "Bowler" || player.role === "All-rounder").length >= 5;
  }

  function ownedPlayerIsListable(career, club, playerId) {
    const alreadySold = isOpen(career) && get(career).lots.some(
      (lot) => lot.playerId === playerId && lot.status === "sold",
    );
    return !alreadySold && !isListed(career, playerId) && Boolean(careerModel().getPlayer(career, playerId)) &&
      transferableReserve(career, club, playerId);
  }

  function canList(career, playerId) {
    if (!isOpen(career)) return false;
    return ownedPlayerIsListable(career, careerModel().getClub(career), playerId);
  }

  function listCandidates(career) {
    if (!isOpen(career)) return [];
    return careerModel().getSquad(career).filter((player) => canList(career, player.id));
  }

  function seedFor(career, value) {
    const input = `${career.seed}:${career.season}:${career.round}:${value}`;
    let result = 2166136261;
    for (const character of input) {
      result = Math.imul(result ^ character.charCodeAt(0), 16777619);
    }
    return (result >>> 0) / 4294967296;
  }

  function rank(career, candidates, identify) {
    return candidates.map((candidate) => ({
      candidate,
      value: seedFor(career, identify(candidate)),
    })).sort((left, right) => left.value - right.value).map((entry) => entry.candidate);
  }

  function playerEstimate(player, rules) {
    const model = careerModel();
    return rules === reserveRules ? model.signingFee(player) : model.inrPlayerValuation(player);
  }

  function defaultReserve(estimate, sellerId, rules) {
    const fraction = sellerId == null ? 0.75 : 0.95;
    const rounded = Math.round(estimate * fraction / rules.increment) * rules.increment;
    return Math.max(rules.minimum, rules === reserveRules ? rounded : Math.min(rules.maximum, rounded));
  }

  function listingReserve(career, playerId) {
    const player = careerModel().getPlayer(career, playerId);
    const rules = reserveRulesFor(career);
    return player ? defaultReserve(playerEstimate(player, rules), career.managedClubId, rules) : null;
  }

  function newLot(auction, player, sellerId, reserve) {
    const rules = auction.reserveRules ?? reserveRules;
    const estimate = playerEstimate(player, rules);
    return {
      id: `market-${auction.season}-${auction.round}-${auction.nextLotId++}`,
      playerId: player.id,
      sellerId,
      reserve: reserve ?? defaultReserve(estimate, sellerId, rules),
      increment: rules.increment,
      estimate,
      bid: null,
      bidderId: null,
      status: "pending",
      text: "",
      history: [],
    };
  }

  function showNextLot(auction) {
    auction.lotIndex = auction.lots.findIndex((lot) => lot.status === "pending");
    if (auction.lotIndex === -1) {
      auction.status = "closed";
    } else {
      auction.lots[auction.lotIndex].status = "open";
    }
  }

  function create(career) {
    const model = careerModel();
    if (!canOpen(career)) throw new Error("An auction has already been held this round or the season is complete.");
    const rules = reserveRulesFor(career);
    const auction = {
      season: career.season,
      round: career.round,
      managedClubId: career.managedClubId,
      status: "open",
      lotIndex: -1,
      nextLotId: 1,
      lots: [],
      lastResult: null,
      ...(rules === reserveRules ? {} : { reserveRules: { ...rules } }),
    };
    const freeAgents = rank(career, model.getFreeAgents(career), (player) => `free:${player.id}`)
      .slice(0, maximumFreeAgents).map((player) => ({ sellerId: null, player }));
    const sellers = rank(career, career.teams.filter((club) => club.id !== career.managedClubId),
      (club) => `seller:${club.id}`);
    const clubPlayers = sellers.flatMap((club) => {
      const reserves = model.getSquad(career, club.id)
        .filter((player) => ownedPlayerIsListable(career, club, player.id));
      const player = rank(career, reserves, (candidate) => `reserve:${candidate.id}`)[0];
      return player ? [{ sellerId: club.id, player }] : [];
    }).slice(0, maximumRivalPlayers);
    const candidates = rank(career, [...freeAgents, ...clubPlayers], (entry) => `lot:${entry.player.id}`);
    if (!candidates.length) throw new Error("No players are available for auction this round.");
    auction.lots = candidates.map(({ player, sellerId }) => newLot(auction, player, sellerId));
    showNextLot(auction);
    career.auction = auction;
    return auction;
  }

  function listPlayer(career, playerId, reserve = listingReserve(career, playerId)) {
    if (!canList(career, playerId)) {
      throw new Error("List an unselected senior player from a squad with at least twelve players.");
    }
    const price = Number(reserve);
    const { minimum, maximum, increment } = reserveRulesFor(career);
    if (!Number.isSafeInteger(price) || price < minimum || price > maximum || price % increment !== 0) {
      throw new Error(`Set a reserve from ${currency.format(minimum)} to ${currency.format(maximum)} in ${currency.format(increment)} increments.`);
    }
    const auction = get(career);
    const lot = newLot(auction, careerModel().getPlayer(career, playerId), career.managedClubId, price);
    auction.lots.push(lot);
    return lot;
  }

  function amountDue(lot) {
    return lot.bid === null ? lot.reserve : lot.bid + lot.increment;
  }

  function minimumBid(career) {
    const lot = currentLot(career);
    return lot ? amountDue(lot) : null;
  }

  function fundsProblem(club, fee) {
    if (club.roster.length >= (careerModel().maxSquad ?? defaultMaxSquad)) return "The squad is full.";
    if (club.budget < fee) return "The club balance does not cover this bid.";
    return "";
  }

  function playerAvailable(career, lot) {
    if (!careerModel().getPlayer(career, lot.playerId)) return false;
    if (lot.sellerId == null) return career.freeAgents.includes(lot.playerId);
    return transferableReserve(career, careerModel().getClub(career, lot.sellerId), lot.playerId);
  }

  function bidStatus(career) {
    const lot = currentLot(career);
    if (!lot) return { canBid: false, minimum: null, reason: "There is no active lot.", lotId: null };
    const minimum = amountDue(lot);
    const club = careerModel().getClub(career);
    let reason = fundsProblem(club, minimum);
    if (!playerAvailable(career, lot)) reason = "The player is no longer available.";
    else if (lot.sellerId === club.id) reason = "Your club is selling this player.";
    return { canBid: !reason, minimum, reason, lotId: lot.id };
  }

  function requireCurrentLot(career, expectedLotId) {
    const lot = currentLot(career);
    if (!lot) throw new Error("There is no active lot.");
    if (expectedLotId != null && expectedLotId !== lot.id) {
      throw new Error("This lot has already closed. Review the current lot before bidding.");
    }
    return lot;
  }

  function logBid(lot, bidderId, amount) {
    lot.bid = amount;
    lot.bidderId = bidderId;
    lot.history.push({ bidderId, amount });
  }

  function rivalLimit(career, club, player, lot) {
    const squad = careerModel().getSquad(career, club.id);
    const depth = squad.filter((member) => member.role === player.role).length;
    const desiredDepth = { Batter: 4, Bowler: 4, "All-rounder": 2, Wicketkeeper: 2 }[player.role] ?? 2;
    const need = Math.max(-1, Math.min(2, desiredDepth - depth));
    const interest = 0.72 + 0.68 * seedFor(career, `bid:${lot.id}:${club.id}`) + need * 0.14;
    const talent = 0.84 + player.potential / 210;
    return Math.min(club.budget, Math.floor(lot.estimate * interest * talent));
  }

  function rivalBid(career, lot) {
    const amount = amountDue(lot);
    const player = careerModel().getPlayer(career, lot.playerId);
    const bidders = career.teams.filter((club) =>
      club.id !== career.managedClubId && club.id !== lot.sellerId && club.id !== lot.bidderId &&
      !fundsProblem(club, amount),
    ).map((club) => ({ club, limit: rivalLimit(career, club, player, lot) }));
    const leader = bidders.filter((entry) => entry.limit >= amount)
      .sort((left, right) => right.limit - left.limit || left.club.id.localeCompare(right.club.id))[0];
    if (!leader) return false;
    logBid(lot, leader.club.id, amount);
    return true;
  }

  function rememberResult(auction, lot) {
    auction.lastResult = {
      id: lot.id,
      playerId: lot.playerId,
      sellerId: lot.sellerId,
      status: lot.status,
      bid: lot.bid,
      bidderId: lot.bidderId,
      text: lot.text,
    };
  }

  function settle(career, lot) {
    const model = careerModel();
    const auction = get(career);
    const player = model.getPlayer(career, lot.playerId);
    if (!playerAvailable(career, lot)) {
      lot.status = "unsold";
      lot.text = "The player is no longer available.";
    } else if (lot.bidderId === null) {
      lot.status = "unsold";
      lot.text = `No eligible bid reached ${player.name}'s ${currency.format(lot.reserve)} reserve.`;
    } else {
      const winner = model.getClub(career, lot.bidderId);
      model.settleAuction(career, {
        playerId: lot.playerId,
        sellerId: lot.sellerId,
        winnerId: lot.bidderId,
        fee: lot.bid,
      });
      lot.status = "sold";
      lot.text = `${player.name} joined ${winner.name} for ${currency.format(lot.bid)}.`;
    }
    rememberResult(auction, lot);
    showNextLot(auction);
    return lot;
  }

  function bid(career, amount, expectedLotId) {
    const lot = requireCurrentLot(career, expectedLotId);
    const quote = bidStatus(career);
    if (!quote.canBid) throw new Error(quote.reason);
    const price = Number(amount);
    if (!Number.isSafeInteger(price) || price < quote.minimum ||
        (price - quote.minimum) % lot.increment !== 0) {
      throw new Error(`Bid at least ${currency.format(quote.minimum)} in ${currency.format(lot.increment)} increments.`);
    }
    const club = careerModel().getClub(career);
    const problem = fundsProblem(club, price);
    if (problem) throw new Error(problem);
    logBid(lot, club.id, price);
    return rivalBid(career, lot) ? lot : settle(career, lot);
  }

  function pass(career, expectedLotId) {
    const lot = requireCurrentLot(career, expectedLotId);
    if (playerAvailable(career, lot)) {
      while (rivalBid(career, lot)) {
        // Each accepted offer advances the price by one increment.
      }
    }
    return settle(career, lot);
  }

  function close(career) {
    if (!isOpen(career)) throw new Error("There is no open auction.");
    while (isOpen(career)) pass(career);
    return get(career);
  }

  function withdraw(career, lotId) {
    const auction = get(career);
    const lot = isOpen(career) ? auction.lots.find((candidate) => candidate.id === lotId) : null;
    if (!lotIsAvailable(lot ?? {}) || lot.sellerId !== career.managedClubId || lot.bidderId !== null) {
      throw new Error("Only an unbid listing from your club can be withdrawn.");
    }
    const wasCurrent = lot.status === "open";
    lot.status = "withdrawn";
    lot.text = "The selling club withdrew this lot.";
    if (wasCurrent) {
      rememberResult(auction, lot);
      showNextLot(auction);
    }
    return lot;
  }

  const api = {
    bid, bidStatus, canList, canOpen, close, create, currentLot, get, isListed, isOpen,
    listCandidates, listingReserve, listPlayer, minimumBid, pass, reserveRules, reserveRulesFor, withdraw,
  };
  global.CricketAuction = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
