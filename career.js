/* Creasecraft career and club operations */
(() => {
  "use strict";

  const formats = ["T20", "ODI", "FC"];
  const overs = { T20: 20, ODI: 50 };
  const leagueNames = { T20: "Twenty20 League", ODI: "One Day League", FC: "First-Class Championship" };
  const leagueIds = { T20: "t20-league", ODI: "odi-league", FC: "fc-league" };
  const cups = {
    "t20-cup": { name: "Twenty20 Cup", format: "T20" },
    "odi-cup": { name: "One Day Cup", format: "ODI" },
  };
  const cupStages = [
    { id: "quarterfinal", name: "Quarter-finals" },
    { id: "semifinal", name: "Semi-finals" },
    { id: "final", name: "Final" },
  ];
  const clubs = [
    ["northbridge", "Northbridge", "NOR", "Northbridge", "#f1c45f", "Riverside Oval", "Balanced"],
    ["bracken", "Bracken County", "BRA", "Brackenford", "#fb8d79", "Alder Lane", "Green"],
    ["eastport", "Eastport Mariners", "EAS", "Eastport", "#72c7fa", "Harbour End", "Flat"],
    ["westmere", "Westmere", "WES", "Westmere", "#a59bf9", "The Mere", "Dry"],
    ["ironfield", "Ironfield Forge", "IRO", "Ironfield", "#ed9d64", "Foundry Park", "Balanced"],
    ["sunning", "Sunning Heath", "SUN", "Sunning", "#78d5ad", "Sunning Common", "Green"],
    ["kingshaven", "Kingshaven", "KIN", "Kingshaven", "#ea88b0", "Bay View Ground", "Flat"],
    ["stonehill", "Stonehill Vale", "STO", "Stonehill", "#b8d480", "Limestone Oval", "Dry"],
  ];
  const firstNames = [
    "Adil", "Aiden", "Ajay", "Alfie", "Ali", "Arjun", "Ben", "Callum", "Cameron",
    "Daniel", "Dylan", "Elliot", "Finn", "George", "Hamza", "Harris", "Harry",
    "Imran", "Ishan", "Jack", "Jamie", "Jas", "Joe", "Josh", "Karan", "Lachlan",
    "Liam", "Louis", "Mason", "Mateo", "Nathan", "Nikhil", "Noah", "Ollie",
    "Oscar", "Ravi", "Rehan", "Rhys", "Rohan", "Sam", "Tariq", "Theo",
    "Thomas", "Tom", "Will", "Yusuf", "Zak", "Zayn",
  ];
  const surnames = [
    "Ahmed", "Ainsworth", "Akhtar", "Armstrong", "Ashford", "Bailey", "Barker",
    "Bennett", "Chaudhry", "Clarke", "Cole", "Collins", "Cooper", "Dawson",
    "Desai", "Ellis", "Evans", "Fletcher", "Foster", "Gill", "Grant", "Green",
    "Hall", "Harrison", "Iqbal", "Joshi", "Kaul", "Khan", "Lewis", "Mahmood",
    "Mason", "Mistry", "Moran", "Murphy", "Nair", "Osborne", "Patel", "Price",
    "Reed", "Rogers", "Shah", "Singh", "Stewart", "Taylor", "Turner", "Walsh",
    "Warner", "Watson", "White", "Wilson", "Wood", "Wright",
  ];
  const roles = [
    "Batter", "Batter", "Batter", "Batter", "Batter", "Wicketkeeper",
    "Wicketkeeper", "All-rounder", "All-rounder", "Bowler", "Bowler", "Bowler",
    "Bowler", "Bowler", "Bowler",
  ];
  // Each founding club receives the same senior and reserve grade slots.
  // Columns are role, batting, bowling, fielding, keeping, potential and bowling style.
  const foundingSlots = [
    ["Batter",      69, 14, 61, 12, 80, "Part-time"],
    ["Batter",      67, 16, 57, 12, 79, "Part-time"],
    ["Batter",      64, 16, 59, 11, 77, "Part-time"],
    ["Batter",      63, 17, 61, 11, 76, "Part-time"],
    ["Batter",      61, 15, 60, 10, 77, "Part-time"],
    ["Wicketkeeper", 64, 12, 58, 70, 80, "Part-time"],
    ["Wicketkeeper", 61, 12, 57, 66, 78, "Part-time"],
    ["All-rounder", 61, 62, 61, 12, 78, "Right-arm pace"],
    ["All-rounder", 59, 61, 60, 12, 77, "Left-arm pace"],
    ["All-rounder", 57, 60, 58, 12, 76, "Right-arm off-spin"],
    ["Bowler",      30, 68, 59, 10, 81, "Right-arm pace"],
    ["Bowler",      26, 66, 59, 10, 79, "Left-arm pace"],
    ["Bowler",      31, 67, 62, 10, 80, "Right-arm off-spin"],
    ["Bowler",      25, 65, 60, 10, 78, "Right-arm leg-spin"],
    ["Bowler",      24, 63, 58, 10, 77, "Right-arm pace"],
    ["Bowler",      28, 64, 58, 10, 77, "Left-arm orthodox"],
  ];
  const foundingXISlots = [0, 1, 2, 3, 5, 7, 8, 10, 11, 12, 13];
  function t20XIGrade(players) {
    if (!players.length) return null;
    const strongest = (skill, count) => {
      const ratings = players.map(player => player[skill]).sort((a, b) => b - a).slice(0, count);
      return ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
    };
    return Math.round(.45 * strongest("batting", 7) + .4 * strongest("bowling", 5) +
      .1 * strongest("fielding", 11) + .05 * strongest("keeping", 1));
  }
  const foundingStarterStrength = t20XIGrade(foundingXISlots.map(slot => {
    const [, batting, bowling, fielding, keeping] = foundingSlots[slot];
    return { batting, bowling, fielding, keeping };
  }));
  const foundingSkillPairs = [[0, 1], [2, 3], [7, 8], [10, 11], [12, 13], [14, 15]];
  const styles = ["Right-arm pace", "Left-arm pace", "Right-arm off-spin", "Right-arm leg-spin", "Left-arm orthodox"];
  const facilityNames = { training: "Training centre", academy: "Academy", stadium: "Ground" };
  const minSquad = 11;
  const maxSquad = 21;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function random(career) {
    career.randomState = (Math.imul(career.randomState, 1664525) + 1013904223) >>> 0;
    return career.randomState / 4294967296;
  }

  function between(career, min, max) {
    return min + Math.floor(random(career) * (max - min + 1));
  }

  function shuffled(career, items) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index--) {
      const other = between(career, 0, index);
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function welcome(career, title, body, type = "Club", clubId = career.managedClubId) {
    career.inbox.unshift({
      id: career.nextMessageId++,
      clubId,
      season: career.season,
      round: career.round,
      title,
      body,
      type,
    });
  }

  function ledgerEntry(career, club, amount, label, category, source) {
    if (source && career.ledger.some((row) => row.source === source)) return;
    club.budget += amount;
    career.ledger.unshift({
      id: career.nextTransactionId++,
      clubId: club.id,
      season: career.season,
      round: career.round,
      amount,
      label,
      category,
      balance: club.budget,
      ...(source ? { source, amountPence: amount * 100, balancePence: club.budget * 100 } : {}),
    });
  }

  const inrEconomyVersion = "inr-club-v1";
  const inrStartingBudget = 1_500_000;
  const inrAuctionRules = Object.freeze({ minimum: 25_000, maximum: 300_000, increment: 2_500 });
  const legacyOperatingRates = {
    distribution: 18_000, sponsorship: 8_000, topDivisionPremium: 0,
    overhead: 8_000, overheadPerUpgrade: 350, home: 7_000, homePerStadiumUpgrade: 0, away: 4_000,
    cupWinner: 45_000, cupRunnerUp: 15_000,
  };
  const inrOperatingRates = {
    distribution: 30_000, sponsorship: 80_000, topDivisionPremium: 12_000,
    overhead: 17_500, overheadPerUpgrade: 1_500, home: 15_000, homePerStadiumUpgrade: 2_000, away: 10_000,
    cupWinner: 175_000, cupRunnerUp: 65_000,
  };

  function usesInrEconomy(career) {
    return career?.production?.economyVersion === inrEconomyVersion;
  }

  function startingClubBudget(career) {
    return !career || usesInrEconomy(career) ? inrStartingBudget : 250_000;
  }

  function inrContractWage(player, youth = false) {
    if (youth) return 4_000;
    const skill = Math.max(player.batting, player.bowling, player.keeping);
    const rolePremium = player.role === "All-rounder" ? 1_000 : player.role === "Wicketkeeper" ? 750 : 0;
    return Math.round((1_200 + skill * 90 + rolePremium) / 500) * 500;
  }

  function inrPlayerValuation(player) {
    const skill = Math.max(player.batting, player.bowling, player.keeping);
    const qualityPremium = 90 * Math.max(0, skill - 52) ** 2;
    const upside = Math.max(0, player.potential - skill) * (player.age <= 25 ? 900 : 400);
    return Math.round(5 * player.wage + qualityPremium + upside);
  }

  function operatingRates(career) {
    return usesInrEconomy(career) ? inrOperatingRates : legacyOperatingRates;
  }

  function enableProduction(career, fresh = false) {
    if (career.production?.engineVersion === "v2") return career;
    career.production = {
      engineVersion: "v2", economySeason: career.season + (fresh ? 0 : 1),
      ...(fresh ? { economyVersion: inrEconomyVersion } : {}),
    };
    return career;
  }

  function setT20RulesVersion(career, version) {
    const engine = globalThis.CricketEngine;
    if (career.production?.engineVersion !== "v2" || !engine?.supportsT20RulesVersion?.(version)) {
      throw new Error("Choose a supported T20 rules version for a weighted-engine career.");
    }
    if (version === engine.T20_LEAGUE_CALIBRATION.version) delete career.production.t20RulesVersion;
    else career.production.t20RulesVersion = version;
    return career;
  }

  function productionEconomy(career) {
    return Number.isInteger(career.production?.economySeason) && career.season >= career.production.economySeason;
  }

  function wrapLedger(career, club, amount, label, category, source) {
    ledgerEntry(career, club, amount, label, category, `${career.season}:${career.round}:${club.id}:${source}`);
  }

  function roundOperatingCosts(career, club) {
    const wages = getSquad(career, club.id).reduce((total, player) => total + player.wage, 0);
    const facilityLevels = Object.values(club.facilities).reduce((total, level) => total + Math.max(0, level - 1), 0);
    const rates = operatingRates(career);
    return { wages, overhead: rates.overhead + rates.overheadPerUpgrade * facilityLevels };
  }

  function sponsorPayment(rates, club) {
    return rates.sponsorship + (club.division === 1 ? rates.topDivisionPremium : 0);
  }

  function homeMatchCost(rates, club) {
    return rates.home + (club.facilities.stadium - 1) * rates.homePerStadiumUpgrade;
  }

  function gateEstimate(career, club, fixture) {
    const level = club.facilities.stadium;
    if (usesInrEconomy(career)) {
      const upgrades = level - 1;
      const capacity = 800 + upgrades * 400;
      const cup = fixture.kind === "cup";
      const appeal = cup ? (fixture.stage === "final" ? 1.35 : 1.18) : { T20: 1.1, ODI: 1, FC: .83 }[fixture.format];
      const localDemand = club.division === 1 ? 1 : .85;
      const attendance = Math.min(capacity, Math.round((480 + upgrades * 140) * appeal * localDemand));
      const price = { T20: 120, ODI: 100, FC: 90 }[fixture.format] + (cup ? 30 : 0);
      return { attendance, capacity, price, amount: attendance * price };
    }
    const capacity = 5000 + (level - 1) * 1500;
    const appeal = fixture.kind === "cup" ? 1.12 : { T20: 1.08, ODI: 1, FC: 0.92 }[fixture.format];
    const attendance = Math.min(capacity, Math.round((4000 + (level - 1) * 500) * appeal));
    return { attendance, capacity, price: 12, amount: attendance * 12 };
  }

  function financialOverview(career, clubId = career.managedClubId, committed = 0, round = career.round) {
    const club = requireClub(career, clubId);
    const { wages, overhead } = roundOperatingCosts(career, club);
    const fixtures = career.fixtures.filter((fixture) => fixture.round === round);
    const home = fixtures.filter((fixture) => fixture.homeId === clubId);
    const away = fixtures.filter((fixture) => fixture.awayId === clubId);
    const active = productionEconomy(career);
    const rates = operatingRates(career);
    const operatingRound = active && paysWeeklyCosts(career, fixtures);
    const gates = home.reduce((sum, fixture) => sum + (active ? gateEstimate(career, club, fixture).amount : 22000 + club.facilities.stadium * 3500), 0);
    const income = (active ? (operatingRound ? rates.distribution + sponsorPayment(rates, club) : 0) : home.length + away.length > 0 ? 8500 : 0) + gates;
    const outgoing = active ? (operatingRound ? wages + overhead : 0) + homeMatchCost(rates, club) * home.length + rates.away * away.length
      : (home.length + away.length > 0 ? wages : 0);
    return {
      cash: club.budget, committed, available: Math.max(0, club.budget - committed),
      projectedNet: fixtures.length ? income - outgoing : null,
      production: active, effectiveSeason: career.production?.economySeason ?? null,
    };
  }

  function paysWeeklyCosts(career, fixtures) {
    return !career.production?.founding || fixtures.some((fixture) => fixture.kind === "league");
  }

  function fixturePitchProfile(career, fixture, preset) {
    if (!fixture || !globalThis.CricketEngine?.resolvePitchProfile) return null;
    const index = Math.max(0, career.teams.findIndex((club) => club.id === fixture.homeId));
    const home = getClub(career, fixture.homeId);
    const ground = {
      boundaryMetres: [70, 66, 73, 68, 74, 65, 77, 71][index % 8],
      outfieldSpeed: [54, 48, 64, 45, 59, 63, 50, 57][index % 8],
    };
    return globalThis.CricketEngine.resolvePitchProfile(preset ?? home?.pitch ?? "Balanced", ground);
  }

  function emptyPlayerStats() {
    return {
      matches: 0, innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, best: 0,
      bestNotOut: false, notOuts: 0, bowlingBalls: 0, bowlingRuns: 0, wickets: 0,
      bowlingInnings: 0, bestBowling: null,
    };
  }

  function playerStats(player, format) {
    assertFormat(format);
    return player.stats?.[format] ?? emptyPlayerStats();
  }

  function addFixtureStats(career, fixture) {
    const byId = new Map(career.players.map((player) => [player.id, player]));
    const { format } = fixture;
    function totals(id) {
      const player = byId.get(id);
      if (!player) return null;
      player.stats ??= {};
      player.stats[format] ??= emptyPlayerStats();
      return player.stats[format];
    }

    const participants = new Set();
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      const lineup = fixture.result.lineups?.[teamId] ??
        fixture.result.innings.find((inning) => inning.teamId === teamId)?.batting?.map((row) => row.id);
      for (const id of lineup?.length ? lineup : getLineup(career, teamId, format).map((player) => player.id)) {
        participants.add(id);
      }
    }
    for (const id of participants) {
      const stats = totals(id);
      if (stats) stats.matches++;
    }
    for (const inning of fixture.result.innings) {
      const batting = inning.batting ?? [];
      for (const row of batting) {
        if (!row.started) continue;
        const stats = totals(row.id);
        if (!stats) continue;
        stats.innings++;
        stats.runs += row.runs;
        stats.balls += row.balls;
        stats.fours += row.fours;
        stats.sixes += row.sixes;
        const notOut = !row.dismissal;
        if (notOut) stats.notOuts++;
        if (row.runs > stats.best || (row.runs === stats.best && notOut)) {
          stats.best = row.runs;
          stats.bestNotOut = notOut;
        }
      }
      for (const row of inning.bowling ?? []) {
        if (!row.balls && !row.wides && !row.noBalls) continue;
        const stats = totals(row.id);
        if (!stats) continue;
        stats.bowlingInnings++;
        stats.bowlingBalls += row.balls;
        stats.bowlingRuns += row.runs;
        stats.wickets += row.wickets;
        const best = stats.bestBowling;
        if (!best || row.wickets > best.wickets || (row.wickets === best.wickets && row.runs < best.runs)) {
          stats.bestBowling = { wickets: row.wickets, runs: row.runs };
        }
      }
    }
  }

  function seasonSummary(career) {
    const competitions = Object.fromEntries(formats.filter((format) => leagueDivisions(career, format).length).map((format) => {
      const divisions = Object.fromEntries(leagueDivisions(career, format).map((division) => {
        const table = standings(career, format, division).map(({ teamId, played, won, lost, tied, drawn, points, nrr, quotient }) => ({
          teamId, played, won, lost, tied, drawn, points, nrr, quotient,
        }));
        return [division ?? "open", { championId: table[0]?.teamId ?? null, standings: table }];
      }));
      return [format, { ...(divisions[1] ?? divisions.open), divisions }];
    }));
    const cupWinners = Object.fromEntries(Object.keys(cups).flatMap((id) => {
      const final = career.fixtures.find((fixture) => fixture.competitionId === id && fixture.stage === "final");
      const championId = final?.result?.advanceId;
      if (!championId) return [];
      const runnerUpId = championId === final.homeId ? final.awayId : final.homeId;
      return [[id, { championId, runnerUpId }]];
    }));
    const topTier = competitions.FC?.divisions[1]?.standings;
    const secondTier = competitions.FC?.divisions[2]?.standings;
    const promotion = {
      promotedId: secondTier?.[0]?.teamId ?? null,
      relegatedId: topTier?.at(-1)?.teamId ?? null,
    };
    return { season: career.season, competitions, cups: cupWinners, promotion };
  }

  function hydrateCareer(career) {
    career.archives ??= [];
    career.history ??= career.archives.map(({ season, fixtures }) => seasonSummary({ ...career, season, fixtures }));
    if (career.recordsVersion !== 1) {
      for (const player of career.players) player.stats = {};
      for (const fixture of career.fixtures) {
        if (fixture.result?.innings.some((inning) => inning.batting?.length)) addFixtureStats(career, fixture);
      }
      career.recordsVersion = 1;
    }
    if (career.competitionVersion !== 1) {
      for (const [index, club] of career.teams.entries()) {
        club.division ??= index < career.teams.length / 2 ? 1 : 2;
        if (!club.lineups.FC) autoSelect(career, club.id, "FC");
      }
      for (const player of career.players) player.appearances.FC ??= 0;
      for (const fixture of career.fixtures) {
        fixture.competitionId ??= leagueIds[fixture.format];
        fixture.kind ??= "league";
        fixture.division ??= null;
      }
      career.fixtures.push(...scheduleSeason(career, { legacy: true }));
      career.formats = formats.slice();
      career.competitionVersion = 1;
    }
    return career;
  }

  function generatePlayer(career, role, options = {}) {
    const age = options.youth ? between(career, 17, 19) : between(career, 20, 35);
    const skill = clamp(between(career, 43, 74) + (options.bonus ?? 0), 34, 86);
    const bowls = role === "Bowler" || role === "All-rounder";
    const batting = role === "Bowler" ? between(career, 14, 38) : skill;
    const bowling = bowls ? clamp(skill + between(career, -9, 5), 22, 86) : between(career, 8, 26);
    const keeping = role === "Wicketkeeper" ? clamp(skill + between(career, 1, 12), 48, 92) : between(career, 4, 19);
    let name;
    do {
      name = firstNames[between(career, 0, firstNames.length - 1)] + " " + surnames[between(career, 0, surnames.length - 1)];
    } while (career.players.some((player) => player.name === name));
    const player = {
      id: "p" + career.nextPlayerId++,
      name,
      age,
      role,
      batting,
      bowling,
      keeping,
      fielding: between(career, 37, 78),
      style: bowls ? styles[between(career, 0, styles.length - 1)] : "Part-time",
      hand: random(career) < 0.27 ? "Left" : "Right",
      potential: clamp(skill + between(career, 5, age < 25 ? 24 : 12), 42, 96),
      form: between(career, 52, 73),
      fatigue: 0,
      wage: options.youth ? 550 : Math.round((500 + skill * 18 + (bowls ? 70 : 0)) / 25) * 25,
      trainedRound: null,
      appearances: { T20: 0, ODI: 0, FC: 0 },
      stats: Object.fromEntries(formats.map((format) => [format, emptyPlayerStats()])),
    };
    if (usesInrEconomy(career)) player.wage = inrContractWage(player, options.youth);
    career.players.push(player);
    return player;
  }

  function generateFoundingSquad(career, strengthOffset = 0) {
    const schema = globalThis.CricketEngine?.resolvePlayerAttributes?.({ id: "founding-starter" });
    if (!schema) throw new Error("The match engine is unavailable.");
    const skillGroups = Object.keys(schema).filter((group) => group !== "consistency");
    const ages = shuffled(career, [21, 22, 23, 24, 24, 25, 25, 26, 26, 27, 27, 28, 28, 29, 30, 31]);
    const adjusted = value => clamp(value + strengthOffset, 1, 96);
    const players = foundingSlots.map(([role, bat, bowl, field, keep, ceiling, style], index) => {
      const [batting, bowling, fielding, keeping, potential] = [bat, bowl, field, keep, ceiling].map(adjusted);
      const player = generatePlayer(career, role);
      Object.assign(player, { batting, bowling, fielding, keeping, potential, style, age: ages[index], form: 60 });
      const skill = Math.max(batting, bowling, keeping);
      player.wage = usesInrEconomy(career) ? inrContractWage(player)
        : Math.round((500 + skill * 18 + (style === "Part-time" ? 0 : 70)) / 25) * 25;
      player.attributes = { consistency: 60 };
      for (const group of skillGroups) {
        player.attributes[group] = Object.fromEntries(Object.keys(schema[group]).map((key) => [key, player[group]]));
      }
      return player;
    });
    // Give partners opposite strengths; preserve every group total and every
    // individual attribute total across the starting XI and reserves.
    for (const [first, second] of foundingSkillPairs) {
      for (const group of skillGroups) {
        const keys = shuffled(career, Object.keys(schema[group]));
        for (let index = 0; index + 1 < keys.length; index += 2) {
          const offset = between(career, 2, 5);
          players[first].attributes[group][keys[index]] += offset;
          players[first].attributes[group][keys[index + 1]] -= offset;
          players[second].attributes[group][keys[index]] -= offset;
          players[second].attributes[group][keys[index + 1]] += offset;
        }
      }
    }
    return players;
  }

  function setFoundingLineup(career, club, squad) {
    const starters = foundingXISlots.map((slot) => squad[slot]).sort((first, second) => second.batting - first.batting);
    setLineup(career, starters.map((player) => player.id), club.id, "T20");
  }

  function foundingClubStrength(career, clubId) {
    const selected = getLineup(career, clubId, "T20");
    return t20XIGrade(selected.length === 11 ? selected : getSquad(career, clubId).slice(0, 11));
  }

  function balanceFoundingLineup(career, clubId) {
    const current = getLineup(career, clubId, "T20");
    if (current.length === 11 && current.filter(isBowler).length >= 6) return false;
    const squad = getSquad(career, clubId);
    const pick = (role, rating, count) => squad.filter(player => player.role === role)
      .sort((first, second) => second[rating] - first[rating]).slice(0, count);
    const players = [
      ...pick("Batter", "batting", 4), ...pick("Wicketkeeper", "keeping", 1),
      ...pick("All-rounder", "bowling", 2), ...pick("Bowler", "bowling", 4),
    ];
    if (players.length !== 11) return false;
    setLineup(career, players.sort((first, second) => second.batting - first.batting).map(player => player.id), clubId, "T20");
    return true;
  }

  function addFoundingClub(career, { id, name, division, strengthOffset = 0, automated = false }) {
    if (!career.production?.founding || getClub(career, id)) throw new Error("Choose an unused founding club.");
    const squad = generateFoundingSquad(career, strengthOffset);
    const initials = name.split(" ").map((word) => Array.from(word)[0]).join("");
    const club = {
      id, name, shortName: (initials.length >= 3 ? initials : name).slice(0, 3).toUpperCase(),
      city: name, color: clubs[career.teams.length % clubs.length][4], ground: name + " Ground", pitch: "Balanced",
      roster: squad.map((player) => player.id), lineups: { T20: [], ODI: [], FC: [] },
      division, budget: startingClubBudget(career), facilities: { training: 1, academy: 1, stadium: 1 }, youthSeason: 0,
      ...(automated ? { automated: true } : {}),
    };
    career.teams.push(club);
    for (const format of formats) autoSelect(career, id, format);
    setFoundingLineup(career, club, squad);
    if (!automated) welcome(career, "Welcome to " + name, "Prepare your XI for the published Division " + division + " calendar.", "Board", id);
    return club;
  }

  function roundRobin(teamIds) {
    const pairings = [];
    const rotation = [...teamIds];
    for (let index = 0; index < rotation.length - 1; index++) {
      pairings.push(rotation.slice(0, rotation.length / 2).map((homeId, position) => {
        const awayId = rotation[rotation.length - 1 - position];
        const swap = position === 0 ? index % 2 : position % 2;
        return swap ? [awayId, homeId] : [homeId, awayId];
      }));
      rotation.splice(1, 0, rotation.pop());
    }
    return [...pairings, ...pairings.map((matches) => matches.map(([homeId, awayId]) => [awayId, homeId]))];
  }

  function scheduleSeason(career, { legacy = false } = {}) {
    const calendars = [1, 2].map((division) => roundRobin(
      career.teams.filter((club) => club.division === division).map((club) => club.id),
    ));
    const fixtures = [];
    const priorCount = legacy ? career.fixtures.length : 0;
    const cupRounds = {};
    let round = legacy ? Math.max(0, ...career.fixtures.map((fixture) => fixture.round)) : 0;
    function addFixture(fixture) {
      const id = career.season + "-" + (priorCount + fixtures.length + 1);
      fixtures.push({ id, round, result: null, ...fixture });
      return id;
    }

    function cupRound(stage, stageIndex) {
      for (const [cupIndex, [competitionId, cup]] of Object.entries(cups).entries()) {
        round++;
        const seeded = career.teams.map((club) => club.id);
        let seed = (career.seed + career.season * 19681 + cupIndex * 183) >>> 0;
        for (let index = seeded.length - 1; index > 0; index--) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const swap = seed % (index + 1);
          [seeded[index], seeded[swap]] = [seeded[swap], seeded[index]];
        }
        const pairings = stageIndex === 0 ? seeded : cupRounds[competitionId];
        const stageFixtures = [];
        for (let index = 0; index < pairings.length; index += 2) {
          stageFixtures.push(addFixture({
            competitionId, kind: "cup", stage: stage.id, format: cup.format,
            homeId: stageIndex === 0 ? pairings[index] : null,
            awayId: stageIndex === 0 ? pairings[index + 1] : null,
            homeFrom: stageIndex > 0 ? pairings[index] : null,
            awayFrom: stageIndex > 0 ? pairings[index + 1] : null,
          }));
        }
        cupRounds[competitionId] = stageFixtures;
      }
    }

    const scheduledFormats = legacy ? ["FC"] : formats;
    for (let index = 0; index < calendars[0].length; index++) {
      for (const format of scheduledFormats) {
        round++;
        for (const [divisionIndex, calendar] of calendars.entries()) {
          for (const [home, away] of calendar[index]) {
            const [homeId, awayId] = career.season % 2 ? [home, away] : [away, home];
            addFixture({ format, homeId, awayId, kind: "league", division: divisionIndex + 1, competitionId: leagueIds[format] });
          }
        }
      }
      const stageIndex = [0, 2, 5].indexOf(index);
      if (stageIndex >= 0) cupRound(cupStages[stageIndex], stageIndex);
    }
    return fixtures;
  }

  function createCareer(seed = Date.now(), { production = false, founding = false, t20RulesVersion } = {}) {
    const numericSeed = (Number(seed) || 1) >>> 0;
    const career = {
      seed: numericSeed,
      randomState: numericSeed,
      season: 1,
      round: 1,
      managedClubId: null,
      teams: [],
      players: [],
      freeAgents: [],
      fixtures: [],
      formats: founding ? ["T20"] : formats.slice(),
      ledger: [],
      inbox: [],
      scouting: {},
      archives: [],
      history: [],
      recordsVersion: 1,
      competitionVersion: 1,
      nextPlayerId: 1,
      nextMessageId: 1,
      nextTransactionId: 1,
    };
    if (production || founding) enableProduction(career, true);
    if (t20RulesVersion !== undefined) setT20RulesVersion(career, t20RulesVersion);
    for (const [index, [id, name, shortName, city, color, ground, pitch]] of clubs.entries()) {
      const bonus = founding ? 0 : between(career, -4, 5);
      const squad = founding ? generateFoundingSquad(career) : roles.map((role) => generatePlayer(career, role, { bonus }));
      const club = {
        id, name, shortName, city, color, ground, pitch: founding ? "Balanced" : pitch,
        roster: squad.map((player) => player.id),
        lineups: { T20: [], ODI: [], FC: [] },
        division: founding || index < clubs.length / 2 ? 1 : 2,
        budget: career.production ? startingClubBudget(career) : 175000,
        facilities: { training: 1, academy: 1, stadium: 1 },
        youthSeason: 0,
      };
      career.teams.push(club);
      for (const format of formats) autoSelect(career, club.id, format);
      if (founding) setFoundingLineup(career, club, squad);
    }
    career.freeAgents = roles.map((role) => generatePlayer(career, role).id);
    if (founding) {
      career.production.founding = true;
      career.production.starterRatingsVersion = 1;
      return career;
    }
    career.fixtures = scheduleSeason(career);
    return career;
  }

  function getClub(career, clubId = career.managedClubId) {
    return career.teams.find((club) => club.id === clubId) ?? null;
  }

  function requireClub(career, clubId = career.managedClubId) {
    const club = getClub(career, clubId);
    if (!club) throw new Error("Choose a club to continue.");
    return club;
  }

  function getSquad(career, clubId = career.managedClubId) {
    const club = getClub(career, clubId);
    if (!club) return [];
    return club.roster.map((id) => getPlayer(career, id)).filter(Boolean);
  }

  function getPlayer(career, id) {
    return career.players.find((player) => player.id === id) ?? null;
  }

  function getDivision(career, clubId = career.managedClubId) {
    return getClub(career, clubId)?.division ?? null;
  }

  function leagueDivisions(career, format) {
    return [...new Set(career.fixtures.filter((fixture) => fixture.format === format && fixture.kind !== "cup")
      .map((fixture) => fixture.division ?? null))].sort();
  }

  function getCompetitions(career) {
    return [
      ...formats.filter((format) => leagueDivisions(career, format).length).map((format) => ({
        id: leagueIds[format], name: leagueNames[format], format, kind: "league",
      })),
      ...Object.entries(cups).filter(([id]) => career.fixtures.some((fixture) => fixture.competitionId === id))
        .map(([id, cup]) => ({ id, ...cup, kind: "cup" })),
    ];
  }

  function cupBracket(career, cupId) {
    if (!Object.hasOwn(cups, cupId)) return [];
    const fixtures = career.fixtures.filter((fixture) => fixture.competitionId === cupId);
    return cupStages.map((stage) => ({ ...stage, fixtures: fixtures.filter((fixture) => fixture.stage === stage.id) }));
  }

  function isSeasonComplete(career) {
    return !getRoundFixtures(career).length;
  }

  function getRoundFixtures(career) {
    return career.fixtures.filter((fixture) => fixture.round === career.round);
  }

  function getNextFixture(career) {
    if (!career.managedClubId) return null;
    return getRoundFixtures(career).find((fixture) => !fixture.result &&
      (fixture.homeId === career.managedClubId || fixture.awayId === career.managedClubId)) ?? null;
  }

  function currentFormat(career) {
    return getRoundFixtures(career)[0]?.format ?? "T20";
  }

  function assertFormat(format) {
    if (!formats.includes(format)) throw new Error("Choose a supported competition format.");
  }

  function selectClub(career, clubId) {
    const club = requireClub(career, clubId);
    if (career.managedClubId === clubId) return club;
    if (globalThis.CricketAuction?.isOpen(career)) throw new Error("Finish the auction before changing clubs.");
    career.managedClubId = club.id;
    welcome(career, "Your first week at " + club.name, "Set your XI and review the calendar before opening day.", "Board");
    return club;
  }

  function isBowler(player) {
    return player.role === "Bowler" || player.role === "All-rounder";
  }

  function getLineup(career, clubId = career.managedClubId, format = currentFormat(career)) {
    assertFormat(format);
    const club = getClub(career, clubId);
    if (!club) return [];
    const squad = getSquad(career, clubId);
    return (club.lineups[format] ?? []).map((id) => squad.find((player) => player.id === id)).filter(Boolean);
  }

  function setLineup(career, playerIds, clubId = career.managedClubId, format = currentFormat(career)) {
    const club = requireClub(career, clubId);
    assertFormat(format);
    if (!Array.isArray(playerIds) || playerIds.length > 11 || new Set(playerIds).size !== playerIds.length ||
        !playerIds.every((id) => club.roster.includes(id))) {
      throw new Error("Select up to eleven different squad members.");
    }
    if (playerIds.some((id) => globalThis.CricketAuction?.isListed(career, id))) {
      throw new Error("An auction-listed player cannot be added to a playing XI.");
    }
    club.lineups[format] = playerIds.slice();
    return getLineup(career, clubId, format);
  }

  function autoSelect(career, clubId = career.managedClubId, format = currentFormat(career), excluded = new Set()) {
    const squad = getSquad(career, clubId).filter((player) =>
      !excluded.has(player.id) && !globalThis.CricketAuction?.isListed(career, player.id));
    const fitness = (player) => (player.form - player.fatigue) * 0.18;
    const bowlRating = (player) => player.bowling + player.batting * (format === "T20" ? 0.16 : 0.10) + fitness(player);
    const batRating = (player) => player.batting + fitness(player);
    const keeper = squad.filter((player) => player.role === "Wicketkeeper")
      .sort((a, b) => b.keeping + batRating(b) * 0.55 - a.keeping - batRating(a) * 0.55)[0];
    const attack = squad.filter(isBowler).sort((a, b) => bowlRating(b) - bowlRating(a)).slice(0, 5);
    const selected = keeper ? [keeper, ...attack] : attack;
    const remaining = squad.filter((player) => !selected.includes(player)).sort((a, b) => batRating(b) - batRating(a));
    return setLineup(career, [...selected, ...remaining].slice(0, 11)
      .sort((a, b) => batRating(b) - batRating(a)).map((player) => player.id), clubId, format);
  }

  function movePlayer(career, playerId, offset, format = currentFormat(career)) {
    const club = requireClub(career);
    assertFormat(format);
    const order = club.lineups[format].slice();
    const from = order.indexOf(playerId);
    if (from < 0) throw new Error("This player is outside the XI.");
    const to = clamp(from + Math.sign(offset), 0, order.length - 1);
    order.splice(from, 1);
    order.splice(to, 0, playerId);
    return setLineup(career, order, club.id, format);
  }

  function createMatch(career, fixture = getNextFixture(career), options = {}) {
    if (!fixture) throw new Error("There is no fixture in this round.");
    if (!globalThis.CricketEngine) throw new Error("The match engine is unavailable.");
    const homeClub = requireClub(career, fixture.homeId);
    const awayClub = requireClub(career, fixture.awayId);
    function matchTeam(club) {
      const players = getLineup(career, club.id, fixture.format);
      if (players.length !== 11) throw new Error("Select eleven players for " + club.name + " before the match.");
      const controls = options.teamControls?.[club.id] ?? (club.id === career.managedClubId ? options : {});
      return {
        id: club.id,
        name: club.name,
        players: players.map((player) => ({ ...player })),
        wicketKeeperId: controls.keeperId,
        battingIntent: controls.battingIntent ?? "Balanced",
        ...(controls.fieldPreset ? { fieldPreset: controls.fieldPreset } : {}),
        bowlingOrder: controls.bowlingOrder ?? players.slice().sort((a, b) => b.bowling - a.bowling)
          .slice(0, 6).map((player) => player.id),
      };
    }
    const seed = fixtureSeed(career, fixture);
    const engineVersion = options.engineVersion ?? career.production?.engineVersion;
    const pitch = options.pitch ?? homeClub.pitch;
    const calibratedT20 = engineVersion === "v2" && fixture.format === "T20" &&
      (fixture.kind === "league" || fixture.kind === "cup");
    const matchOptions = {
      home: matchTeam(homeClub),
      away: matchTeam(awayClub),
      format: fixture.format,
      pitch,
      ...(engineVersion === "v2" ? { engineVersion, pitchProfile: fixturePitchProfile(career, fixture, pitch) ?? undefined } : {}),
      ...(options.fieldingTraceVersion === 1 ? { fieldingTraceVersion: 1 } : {}),
      ...(calibratedT20 ? {
        t20Calibration: career.production?.t20RulesVersion ?? globalThis.CricketEngine.T20_LEAGUE_CALIBRATION.version,
      } : {}),
      toss: options.toss ?? "auto",
      managedTeamId: career.managedClubId,
      tossTeamId: options.tossTeamId ?? career.managedClubId,
      humanTeamIds: options.humanTeamIds,
      seed,
    };
    let match = globalThis.CricketEngine.createMatch(matchOptions);
    const tossChoice = options.teamControls?.[match.toss.teamId]?.toss;
    if (tossChoice === "bat" || tossChoice === "bowl") {
      match = globalThis.CricketEngine.createMatch({ ...matchOptions, toss: tossChoice, tossTeamId: match.toss.teamId });
    }
    match.fixtureId = fixture.id;
    return match;
  }

  function fixtureSeed(career, fixture) {
    return (career.seed + career.season * 1009 + Number(fixture.id.split("-")[1]) * 239) >>> 0;
  }

  function resolveCupResult(career, fixture, result, match, { onSuperOver, onSuperOverDelivery } = {}) {
    if (fixture.kind !== "cup") return result;
    if (result.winnerId) return { ...result, advanceId: result.winnerId };
    let advanceId;
    let tieBreak;
    if (match && globalThis.CricketEngine.playSuperOver) {
      let firstBattingId = match.innings[1].teamId;
      for (let index = 0; index < 3; index++) {
        const decider = globalThis.CricketEngine.playSuperOver({
          home: match.home, away: match.away, pitch: match.pitch,
          ...(match.engineVersion === "v2" ? { engineVersion: "v2", pitchProfile: match.pitchProfile } : {}),
          ...(match.fieldingTraceVersion === 1 ? { fieldingTraceVersion: 1 } : {}),
          firstBattingId,
          seed: (fixtureSeed(career, fixture) + 65537 * (index + 1)) >>> 0,
        }, onSuperOverDelivery);
        onSuperOver?.(decider);
        if (!decider.result.winnerId) {
          firstBattingId = decider.innings[1].teamId;
          continue;
        }
        advanceId = decider.result.winnerId;
        tieBreak = {
          type: "super-over",
          attempts: index + 1,
          innings: decider.innings.map(({ teamId, runs, wickets, balls }) => ({ teamId, runs, wickets, balls })),
        };
        break;
      }
    }
    if (!advanceId) {
      const bowlOutSeed = fixtureSeed(career, fixture);
      const bowlers = (teamId) => getLineup(career, teamId, fixture.format).slice()
        .sort((a, b) => b.bowling - a.bowling).slice(0, 5);
      const score = (teamId, side) => bowlers(teamId).reduce((total, player, index) => {
        const roll = (Math.imul(bowlOutSeed ^ (side * 37 + index * 137), 1664525) + 1013904223) >>> 0;
        return total + player.bowling * 0.7 + roll / 4294967296 * 35;
      }, 0);
      advanceId = score(fixture.homeId, 1) >= score(fixture.awayId, 2) ? fixture.homeId : fixture.awayId;
      tieBreak = { type: "bowl-out" };
    }
    const method = tieBreak.type === "super-over" ? "a Super Over" : "a bowl-out";
    return { ...result, advanceId, tieBreak, text: "Match tied. " + requireClub(career, advanceId).name + " advanced after " + method + "." };
  }

  function recordResult(career, fixture, match, options) {
    const inningsCount = match?.innings?.length ?? 0;
    const validInnings = fixture?.format === "FC" ? inningsCount >= 1 && inningsCount <= 4 : inningsCount === 2;
    if (!fixture || match?.status !== "complete" || match.home?.id !== fixture.homeId || match.away?.id !== fixture.awayId ||
        match.format !== fixture.format || (match.fixtureId && match.fixtureId !== fixture.id) || !validInnings || !match.result) {
      throw new Error("Finish the current fixture before advancing.");
    }
    const innings = match.innings.map((inning) => ({
      teamId: inning.teamId,
      runs: inning.runs,
      wickets: inning.wickets,
      balls: inning.balls,
      number: inning.number,
      target: inning.target,
      endReason: inning.endReason,
      extras: inning.extras,
      batting: inning.batting,
      bowling: inning.bowling,
    }));
    const lineups = Object.fromEntries([match.home, match.away].map((team) => [team.id, team.players.map((player) => player.id)]));
    const final = { ...match.result, innings, lineups, ...(match.engineVersion ? { engineVersion: match.engineVersion } : {}) };
    if (match.engineVersion === "v2" && match.pitchProfile) final.pitchProfile = { ...match.pitchProfile };
    if (match.t20Calibration) final.t20CalibrationVersion = match.t20Calibration.version;
    if (match.clock) {
      final.clock = { ...match.clock };
      final.followOn = match.followOn ? { ...match.followOn } : null;
    }
    return resolveCupResult(career, fixture, final, match, options);
  }

  function simulatedResult(career, fixture) {
    if (globalThis.CricketEngine) {
      const match = createMatch(career, fixture);
      globalThis.CricketEngine.simulate(match);
      return recordResult(career, fixture, match);
    }
    if (fixture.format === "FC") throw new Error("The match engine is required for first-class cricket.");
    const maxBalls = overs[fixture.format] * 6;
    const base = fixture.format === "T20" ? 145 : 245;
    const score = (teamId) => {
      const lineup = getLineup(career, teamId, fixture.format);
      const quality = lineup.slice(0, 7).reduce((sum, player) => sum + player.batting, 0) / 7;
      return {
        teamId, runs: base + Math.round(quality / 2) + between(career, -53, 44),
        wickets: between(career, 3, 9), balls: maxBalls, batting: [], bowling: [], extras: { wides: 0, noBalls: 0 },
      };
    };
    const first = score(fixture.homeId);
    const second = score(fixture.awayId);
    const tied = second.runs === first.runs;
    const chaseWon = second.runs > first.runs;
    if (chaseWon) {
      second.balls = clamp(Math.ceil(maxBalls * (first.runs + 1) / second.runs), 1, maxBalls);
      second.runs = first.runs + 1;
    }
    const winnerId = tied ? null : chaseWon ? fixture.awayId : fixture.homeId;
    const margin = tied ? 0 : chaseWon ? 10 - second.wickets : first.runs - second.runs;
    const type = tied ? "tie" : chaseWon ? "wickets" : "runs";
    return resolveCupResult(career, fixture, {
      winnerId, margin, type,
      text: tied ? "Match tied" : requireClub(career, winnerId).name + " won by " + margin + " " + type,
      innings: [first, second],
    });
  }

  function standings(career, format = "T20", division = getDivision(career)) {
    assertFormat(format);
    const divisions = leagueDivisions(career, format);
    if (!divisions.length) return [];
    const selectedDivision = divisions.includes(null) ? null : Number(division ?? divisions[0]);
    const rows = career.teams.filter((team) => selectedDivision === null || team.division === selectedDivision).map((team) => ({
      team, teamId: team.id, played: 0, won: 0, lost: 0, tied: 0, drawn: 0, points: 0, nrr: 0, quotient: 0,
      runsFor: 0, runsAgainst: 0, ballsFor: 0, ballsAgainst: 0, wicketsFor: 0, wicketsAgainst: 0,
    }));
    const byId = new Map(rows.map((row) => [row.teamId, row]));
    for (const fixture of career.fixtures) {
      if (fixture.format !== format || fixture.kind === "cup" || (fixture.division ?? null) !== selectedDivision || !fixture.result) continue;
      const { winnerId, innings, type } = fixture.result;
      for (const [teamId, opponentId] of [[fixture.homeId, fixture.awayId], [fixture.awayId, fixture.homeId]]) {
        const row = byId.get(teamId);
        if (!row) continue;
        row.played++;
        for (const inning of innings) {
          const balls = format !== "FC" && inning.wickets === 10 ? overs[format] * 6 : inning.balls;
          if (inning.teamId === teamId) {
            row.runsFor += inning.runs;
            row.ballsFor += balls;
            row.wicketsAgainst += inning.wickets;
          } else if (inning.teamId === opponentId) {
            row.runsAgainst += inning.runs;
            row.ballsAgainst += balls;
            row.wicketsFor += inning.wickets;
          }
        }
        if (winnerId === teamId) {
          row.won++;
          row.points += format === "FC" ? 16 : 2;
        } else if (type === "draw") {
          row.drawn++;
          row.points += 5;
        } else if (!winnerId) {
          row.tied++;
          row.points += format === "FC" ? 8 : 1;
        } else {
          row.lost++;
        }
      }
    }
    for (const row of rows) {
      if (row.ballsFor && row.ballsAgainst) row.nrr = 6 * (row.runsFor / row.ballsFor - row.runsAgainst / row.ballsAgainst);
      if (row.runsAgainst && row.wicketsFor && row.wicketsAgainst) {
        row.quotient = row.runsFor / row.wicketsAgainst / (row.runsAgainst / row.wicketsFor);
      }
    }
    return rows.sort((a, b) => b.points - a.points ||
      (format === "FC" ? b.won - a.won || b.quotient - a.quotient : b.nrr - a.nrr) ||
      a.team.name.localeCompare(b.team.name));
  }

  function playRound(career, managedMatch) {
    hydrateCareer(career);
    const managed = requireClub(career);
    if (globalThis.CricketAuction?.isOpen(career)) throw new Error("Finish the auction before advancing the round.");
    const fixtures = getRoundFixtures(career);
    if (fixtures.length === 0) throw new Error("This season is complete.");
    const managedFixture = getNextFixture(career);
    if (managedFixture && !managedMatch && getLineup(career, managed.id, managedFixture.format).length !== 11) {
      throw new Error("Select eleven players before advancing the fixture.");
    }
    const managedResult = managedMatch ? recordResult(career, managedFixture, managedMatch) : null;
    const results = fixtures.map((fixture) => fixture === managedFixture && managedResult ?
      managedResult : fixture.result ?? simulatedResult(career, fixture));
    return settleRound(career, fixtures, results, new Set([managed.id]), false);
  }

  function playSharedRound(career, matchesByFixture, managerClubIds) {
    hydrateCareer(career);
    const fixtures = getRoundFixtures(career);
    if (!fixtures.length) throw new Error("This season is complete.");
    const results = fixtures.map((fixture) => fixture.result ??
      (matchesByFixture.has(fixture.id) ? recordResult(career, fixture, matchesByFixture.get(fixture.id)) : simulatedResult(career, fixture)));
    return settleRound(career, fixtures, results, new Set(managerClubIds), true);
  }

  function settleRound(career, fixtures, results, managedIds, shared) {
    const activeClubs = new Set();
    const production = productionEconomy(career);
    const rates = operatingRates(career);
    if (production && paysWeeklyCosts(career, fixtures)) {
      for (const club of career.teams) {
        const { wages, overhead } = roundOperatingCosts(career, club);
        wrapLedger(career, club, rates.distribution, "League distribution", "Competition", "distribution");
        wrapLedger(career, club, sponsorPayment(rates, club), "Guaranteed sponsorship", "Sponsorship", "sponsorship");
        wrapLedger(career, club, -wages, "Matchweek wages", "Wages", "wages");
        wrapLedger(career, club, -overhead, "Staff and facilities", "Operations", "overhead");
      }
    }
    fixtures.forEach((fixture, index) => {
      activeClubs.add(fixture.homeId);
      activeClubs.add(fixture.awayId);
      if (fixture.result) return;
      fixture.result = results[index];
      addFixtureStats(career, fixture);
      const home = requireClub(career, fixture.homeId);
      const away = requireClub(career, fixture.awayId);
      const winnerId = fixture.result.advanceId ?? fixture.result.winnerId;
      for (const club of [home, away]) {
        const matchLineup = fixture.result.lineups?.[club.id];
        const selected = new Set(matchLineup ?? club.lineups[fixture.format]);
        const squad = getSquad(career, club.id);
        for (const player of squad) {
          if (selected.has(player.id)) {
            const workload = { T20: 8, ODI: 13, FC: 18 }[fixture.format];
            player.fatigue = clamp(player.fatigue + workload, 0, 100);
            const formChange = winnerId === club.id ? 3 : winnerId ? -1 : 0;
            player.form = clamp(player.form + formChange, 12, 100);
            player.appearances[fixture.format]++;
          } else {
            player.fatigue = Math.max(0, player.fatigue - 12);
          }
        }
        if (!production) {
          const payroll = squad.reduce((total, player) => total + player.wage, 0);
          if (shared || managedIds.has(club.id)) ledgerEntry(career, club, -payroll, "Matchweek wages", "Wages");
          else club.budget -= payroll;
        }
      }
      const tickets = 22000 + home.facilities.stadium * 3500;
      for (const club of [home, away]) {
        if (!shared && !managedIds.has(club.id)) continue;
        if (!production) {
          const proceeds = 8500 + (winnerId === club.id ? 8500 : 0);
          ledgerEntry(career, club, proceeds, "Competition payout", "Competition");
        }
        if (managedIds.has(club.id)) {
          welcome(career, fixture.result.text, home.name + " hosted " + away.name + " at " + home.ground + ".", "Match", club.id);
        }
      }
      if (production) {
        const gate = gateEstimate(career, home, fixture);
        const receipt = usesInrEconomy(career) ? `Gate receipts · ${gate.attendance} paid × ₹${gate.price}` : `Gate receipts · ${gate.attendance} paid`;
        wrapLedger(career, home, gate.amount, receipt, "Tickets", `${fixture.id}:gate`);
        wrapLedger(career, home, -homeMatchCost(rates, home), "Home match operations", "Operations", `${fixture.id}:home`);
        wrapLedger(career, away, -rates.away, "Away travel", "Travel", `${fixture.id}:away`);
      } else if (shared || managedIds.has(home.id)) ledgerEntry(career, home, tickets, "Gate receipts", "Tickets");
      else home.budget += tickets;
      if (fixture.kind === "cup" && fixture.stage === "final") {
        for (const club of [home, away]) {
          const champion = club.id === winnerId;
          const label = cups[fixture.competitionId].name + (champion ? " prize" : " runner-up prize");
          if (production) wrapLedger(career, club, champion ? rates.cupWinner : rates.cupRunnerUp, label, "Competition", `${fixture.id}:prize`);
          else ledgerEntry(career, club, champion ? 45000 : 15000, label, "Competition");
        }
      }
    });
    const completed = new Map(career.fixtures.filter((fixture) => fixture.result?.advanceId)
      .map((fixture) => [fixture.id, fixture.result.advanceId]));
    for (const fixture of career.fixtures) {
      fixture.homeId ??= completed.get(fixture.homeFrom) ?? null;
      fixture.awayId ??= completed.get(fixture.awayFrom) ?? null;
    }
    career.round++;
    for (const club of career.teams) {
      if (!activeClubs.has(club.id)) {
        for (const player of getSquad(career, club.id)) player.fatigue = Math.max(0, player.fatigue - 12);
      }
      if (managedIds.has(club.id)) continue;
      autoSelect(career, club.id, currentFormat(career));
    }
    if (isSeasonComplete(career)) {
      for (const clubId of managedIds) {
        welcome(career, "End of season " + career.season, "Review the league tables and cup winners before beginning the next season.", "Board", clubId);
      }
    }
    return fixtures;
  }

  function newSeason(career) {
    const club = requireClub(career);
    if (globalThis.CricketAuction?.isOpen(career)) throw new Error("Finish the auction before starting a new season.");
    return beginNextSeason(career, new Set([club.id]), false);
  }

  function newSharedSeason(career, managerClubIds) {
    return beginNextSeason(career, new Set(managerClubIds), true);
  }

  function renewPlayers(career) {
    for (const player of career.players) {
      player.age++;
      player.form = 60;
      player.fatigue = 0;
      player.trainedRound = null;
    }
  }

  function rollFoundingSeason(career, divisionChanges, { recordTierMoves = false } = {}) {
    hydrateCareer(career);
    if (!career.production?.founding || !isSeasonComplete(career)) throw new Error("Finish the Founding season first.");
    const summary = seasonSummary(career);
    summary.promotion = {
      promotedId: divisionChanges.find(({ reason }) => reason === "promotion")?.clubId ?? null,
      relegatedId: divisionChanges.find(({ reason }) => reason === "relegation")?.clubId ?? null,
    };
    if (recordTierMoves) summary.divisionChanges = [...divisionChanges];
    career.history.push(summary);
    career.archives.push({ season: career.season, fixtures: career.fixtures });
    career.season++;
    career.round = 1;
    career.fixtures = [];
    renewPlayers(career);
    for (const { clubId, to, reason } of divisionChanges) {
      if (reason === "retained") continue;
      const club = requireClub(career, clubId);
      club.division = to;
      const title = reason === "promotion" ? "Promotion secured" : reason === "relegation" ? "Relegation confirmed" : "Founding season placement";
      if (!club.automated) welcome(career, title, "Your club will play in " + (recordTierMoves ? "Tier " : "Division ") + to + " next season.", "Board", clubId);
    }
  }

  function beginNextSeason(career, managedIds, shared) {
    hydrateCareer(career);
    if (!isSeasonComplete(career)) throw new Error("Complete the season before starting the next one.");
    const summary = seasonSummary(career);
    career.history.push(summary);
    career.archives.push({ season: career.season, fixtures: career.fixtures.map((fixture) => ({
      ...fixture,
      result: fixture.result && { ...fixture.result, innings: fixture.result.innings.map((inning) => ({
        teamId: inning.teamId, runs: inning.runs, wickets: inning.wickets, balls: inning.balls,
      })) },
    })) });
    for (const [id, division] of [[summary.promotion.promotedId, 1], [summary.promotion.relegatedId, 2]]) {
      if (!id) continue;
      const movingClub = requireClub(career, id);
      movingClub.division = division;
      const title = division === 1 ? "Promotion secured" : "Relegation confirmed";
      if (managedIds.has(id)) welcome(career, title, "Your club will play in Division " + division + " next season.", "Board", id);
    }
    career.season++;
    career.round = 1;
    renewPlayers(career);
    career.freeAgents.push(...roles.slice(0, 6).map((role) => generatePlayer(career, role).id));
    career.fixtures = scheduleSeason(career);
    for (const club of career.teams) {
      if (!productionEconomy(career) && (shared || managedIds.has(club.id))) ledgerEntry(career, club, 55000, "New season distribution", "Competition");
      if (managedIds.has(club.id)) {
        welcome(career, "Season " + career.season + " begins", "The new fixture calendar is ready. Your academy can recommend another prospect.", "Board", club.id);
      }
    }
    return career;
  }

  function trainPlayer(career, playerId, focus = "batting") {
    const club = requireClub(career);
    const player = getSquad(career).find((candidate) => candidate.id === playerId);
    const trainingKey = career.season + ":" + career.round;
    if (!player) throw new Error("Select a player from your squad.");
    const type = String(focus).toLowerCase();
    if (!["batting", "bowling", "fielding", "keeping", "recovery"].includes(type)) throw new Error("Choose a training focus.");
    if (player.trainedRound === trainingKey) throw new Error("This player has already trained this round.");
    if (type !== "recovery" && player.fatigue >= 85) throw new Error("This player needs a recovery session.");
    if (type === "recovery") {
      player.fatigue = Math.max(0, player.fatigue - 18 - 2 * club.facilities.training);
    } else {
      const previous = player[type];
      const ceiling = Math.max(previous, player.potential);
      player[type] = Math.min(ceiling, previous + (club.facilities.training >= 3 ? 2 : 1));
      if (career.production?.starterRatingsVersion === 1 && player.attributes?.[type]) {
        for (const [key, value] of Object.entries(player.attributes[type])) {
          player.attributes[type][key] = Math.min(100, value + player[type] - previous);
        }
      }
      player.form = Math.min(100, player.form + 2);
      player.fatigue = Math.min(100, player.fatigue + 5);
    }
    player.trainedRound = trainingKey;
    return player;
  }

  function getFreeAgents(career) {
    return career.freeAgents.map((id) => getPlayer(career, id)).filter(Boolean);
  }

  function signingFee(player) {
    return player.wage * 4;
  }

  function scoutPlayer(career, playerId) {
    const club = requireClub(career);
    const player = getFreeAgents(career).find((candidate) => candidate.id === playerId);
    if (!player) throw new Error("This player is no longer on the market.");
    const key = club.id + ":" + player.id;
    if (career.scouting[key]) return career.scouting[key];
    const report = {
      playerId, playerName: player.name, role: player.role,
      assessment: player.potential >= 80 ? "First XI potential" : "Useful squad depth",
      strengths: [
        ["Batting", player.batting], ["Bowling", player.bowling], ["Fielding", player.fielding], ["Keeping", player.keeping],
      ].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([strength]) => strength),
      wage: player.wage,
      fee: signingFee(player),
      potential: player.potential,
    };
    career.scouting[key] = report;
    welcome(career, "Scout report: " + player.name, report.assessment + ". Strengths: " + report.strengths.join(" and ") + ".", "Scouting");
    return report;
  }

  function signPlayer(career, playerId) {
    const club = requireClub(career);
    if (globalThis.CricketAuction?.isListed(career, playerId)) throw new Error("Bid on this player in the auction.");
    const player = getFreeAgents(career).find((candidate) => candidate.id === playerId);
    if (!player) throw new Error("This player is no longer on the market.");
    if (club.roster.length >= maxSquad) throw new Error("Your squad has reached its 21-player limit.");
    const fee = signingFee(player);
    if (club.budget < fee) throw new Error("Your club cannot afford this signing.");
    career.freeAgents = career.freeAgents.filter((id) => id !== playerId);
    club.roster.push(playerId);
    ledgerEntry(career, club, -fee, "Signing bonus: " + player.name, "Transfers");
    welcome(career, player.name + " signs", player.name + " is available for selection.", "Recruitment");
    return player;
  }

  function hasSquadCoverage(players) {
    return players.some((player) => player.role === "Wicketkeeper") && players.filter(isBowler).length >= 5;
  }

  function releasePlayer(career, playerId) {
    const club = requireClub(career);
    if (globalThis.CricketAuction?.isListed(career, playerId)) throw new Error("Withdraw this player's auction listing first.");
    const player = getSquad(career).find((candidate) => candidate.id === playerId);
    if (!player) throw new Error("This player is outside your squad.");
    if (club.roster.length <= minSquad) throw new Error("Keep at least eleven players in the squad.");
    const remaining = getSquad(career).filter((candidate) => candidate.id !== playerId);
    if (!hasSquadCoverage(remaining)) {
      throw new Error("Keep a wicketkeeper and five bowling options in the squad.");
    }
    const fee = player.wage * 2;
    if (club.budget < fee) throw new Error("Your club cannot afford the release settlement.");
    club.roster = club.roster.filter((id) => id !== playerId);
    career.freeAgents.push(playerId);
    for (const format of formats) {
      if (club.lineups[format].includes(playerId)) autoSelect(career, club.id, format);
    }
    ledgerEntry(career, club, -fee, "Release settlement: " + player.name, "Transfers");
    welcome(career, player.name + " leaves the club", "The player has returned to the free-agent market.", "Recruitment");
    return player;
  }

  function settleAuction(career, { playerId, sellerId = null, winnerId, fee }) {
    if (typeof winnerId !== "string" || !winnerId) throw new Error("Choose a winning club for this auction.");
    const player = getPlayer(career, playerId);
    const winner = requireClub(career, winnerId);
    const seller = sellerId === null ? null : requireClub(career, sellerId);
    const owner = career.teams.find((club) => club.roster.includes(playerId));
    if (!player || winner.id === sellerId ||
        (seller ? owner !== seller : owner || !career.freeAgents.includes(playerId))) {
      throw new Error("This player is no longer eligible for auction settlement.");
    }
    if (!Number.isSafeInteger(fee) || fee < 1 || fee > winner.budget) {
      throw new Error("The winning club cannot fund this auction bid.");
    }
    if (winner.roster.length >= maxSquad) {
      throw new Error("The winning club has reached its 21-player squad limit.");
    }
    if (seller) {
      const remaining = getSquad(career, seller.id).filter((member) => member.id !== playerId);
      if (remaining.length < minSquad || !hasSquadCoverage(remaining)) {
        throw new Error("The selling club needs this player to cover its senior squad.");
      }
      if (formats.some((format) => seller.lineups[format]?.includes(playerId))) {
        throw new Error("Remove this player from the playing XI before an auction sale.");
      }
      seller.roster = seller.roster.filter((id) => id !== playerId);
      ledgerEntry(career, seller, fee, "Auction sale: " + player.name, "Transfers");
    } else {
      career.freeAgents = career.freeAgents.filter((id) => id !== playerId);
    }
    winner.roster.push(playerId);
    ledgerEntry(career, winner, -fee, "Auction signing: " + player.name, "Transfers");
    if (winner.id === career.managedClubId || seller?.id === career.managedClubId) {
      welcome(career, "Auction settled: " + player.name, winner.name + " completed the signing.", "Recruitment");
    }
    return player;
  }

  function facilityCost(club, facility, career) {
    const level = club.facilities[facility];
    if (!level || level >= 5) return null;
    const base = usesInrEconomy(career) ? { training: 95_000, academy: 110_000, stadium: 135_000 }
      : { training: 21_000, academy: 24_000, stadium: 28_000 };
    return base[facility] * level;
  }

  function upgradeFacility(career, facility) {
    const club = requireClub(career);
    const cost = facilityCost(club, facility, career);
    if (!cost) throw new Error("This facility cannot be upgraded further.");
    if (club.budget < cost) throw new Error("Your club cannot afford the upgrade.");
    const level = ++club.facilities[facility];
    ledgerEntry(career, club, -cost, facilityNames[facility] + " upgrade", "Facilities");
    welcome(career, facilityNames[facility] + " upgraded", "The facility is now level " + level + ".", "Facilities");
    return level;
  }

  function youthIntake(career) {
    const club = requireClub(career);
    if (club.youthSeason === career.season) throw new Error("Your club has already promoted a prospect this season.");
    if (club.roster.length >= maxSquad) throw new Error("Make room in the squad before promoting a prospect.");
    const role = roles[between(career, 0, roles.length - 1)];
    const player = generatePlayer(career, role, { youth: true, bonus: club.facilities.academy * 4 - 14 });
    club.roster.push(player.id);
    club.youthSeason = career.season;
    welcome(career, player.name + " joins the senior squad", "The academy has promoted a " + player.age + "-year-old " + role.toLowerCase() + ".", "Academy");
    return player;
  }

  globalThis.CricketCareer = {
    createCareer, selectClub, getClub, getPlayer, getSquad, getLineup, setLineup, movePlayer, autoSelect,
    getRoundFixtures, getNextFixture, currentFormat, createMatch, standings, playRound, newSeason, isSeasonComplete,
    playSharedRound, newSharedSeason, rollFoundingSeason, addFoundingClub, recordResult,
    getDivision, leagueDivisions, getCompetitions, cupBracket,
    trainPlayer, getFreeAgents, signingFee, scoutPlayer, signPlayer, releasePlayer, facilityCost,
    upgradeFacility, youthIntake, hydrateCareer, playerStats, settleAuction, maxSquad,
    enableProduction, setT20RulesVersion, financialOverview, fixturePitchProfile,
    usesInrEconomy, startingClubBudget, inrContractWage, inrAuctionRules, inrPlayerValuation,
    foundingClubStrength, foundingStarterStrength, balanceFoundingLineup,
  };
})();
