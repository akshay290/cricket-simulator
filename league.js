"use strict";

const { existsSync, readFileSync } = require("node:fs");
const { join: joinPath } = require("node:path");
const engine = require("./engine.js");
require("./career.js");
const careerModel = globalThis.CricketCareer;
const auction = require("./league-auction.js");
const foundingSchedule = require("./founding-calendar.js");
const foundingPyramid = require("./founding-pyramid.js");
const scheduledBroadcast = require("./scheduled-broadcast.js");

const roundHourOptions = new Set([1, 6, 12, 24, 48, 72]);
const formats = ["T20", "ODI", "FC"];
const intents = ["Defensive", "Cautious", "Balanced", "Positive", "Aggressive"];
const pitches = ["Balanced", "Green", "Dry", "Flat"];
const tossChoices = ["auto", "bat", "bowl"];
const hourMs = 60 * 60 * 1000;
const matchActions = new Set(["ready", "ball", "over", "session", "simulate", "intent", "bowler", "declare", "follow-on", "new-ball"]);
const managementActions = new Set(["lineup", "auto-lineup", "orders", "train", "sign", "release", "scout", "upgrade", "promote-youth"]);

class LeagueError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireFormat(format) {
  if (!formats.includes(format)) throw new LeagueError("Choose a domestic match format.");
  return format;
}

function publicClub({ id, name, shortName, city, color, ground, pitch, division, automated }) {
  return { id, name, shortName, city, color, ground, pitch, division, ...(automated ? { automated: true } : {}) };
}

const baseClubs = careerModel.createCareer(1).teams.map(publicClub);
function catalog() {
  return baseClubs.map((club) => ({ ...club }));
}

function foundingCalendar(league, clubId) {
  const calendar = foundingSchedule.publicCalendar(league?.founding);
  if (Number.isFinite(calendar.rolloverAt)) {
    calendar.transition = {
      season: league.career.season + 1,
      closesAt: calendar.endsAt,
      rolloverAt: calendar.rolloverAt,
      startsAt: foundingSchedule.firstKickoff(calendar.rolloverAt),
    };
    if (clubId && league.phase === "offseason") {
      const placement = foundingDivisionChanges(league, foundingTables(league.career)).find(move => move.clubId === clubId);
      if (placement) calendar.transition.placement = placement;
    }
  }
  if (league?.founding?.pyramid) {
    calendar.pyramid = foundingPyramid.publicPlan(league.founding.pyramid, league.career.season, league.career, careerModel);
  }
  return calendar;
}

function planFoundingPyramid(league, anchorClubId) {
  if (league?.founding?.pyramid) {
    if (league.founding.pyramid.anchorClubId !== anchorClubId) throw new LeagueError("This league already has a five-tier plan.", 409);
    return league.founding.pyramid;
  }
  const plan = foundingPyramid.createPlan(league, anchorClubId);
  league.founding.pyramid = plan;
  return plan;
}

function foundingEntry(league) {
  const season = league?.career.season ?? 1;
  const pyramid = league?.founding?.pyramid;
  const division = pyramid ? foundingPyramid.tiers.at(-1) : 2;
  const currentClubs = pyramid && !foundingPyramid.active(pyramid, season) ? foundingPyramid.slotsPerTier
    : season === 1 ? 4 : league.career.teams.filter(team => team.division === division).length;
  const limit = pyramid ? 12 : 8;
  return { season: season + 1, division, waitlist: league?.founding?.waitlist ?? [], capacity: Math.max(0, limit - currentClubs) };
}

function cleanName(value, label, maxLength) {
  if (typeof value !== "string") throw new LeagueError("Enter " + label + ".");
  const text = value.trim().replace(/\s+/gu, " ");
  if (!text || text.length > maxLength || /[\p{Cc}\p{Cf}]/u.test(text)) {
    throw new LeagueError("Enter " + label + " using up to " + maxLength + " characters.");
  }
  return text;
}

function managerClubIds(league) {
  return Object.values(league.members).map((member) => member.clubId);
}

function managerForClub(league, clubId) {
  return Object.values(league.members).find((member) => member.clubId === clubId);
}

function requireMember(league, managerId) {
  if (typeof managerId !== "string" || !Object.hasOwn(league.members, managerId)) {
    throw new LeagueError("Join this league to continue.", 403);
  }
  return league.members[managerId];
}

function currentFixture(league, clubId) {
  return careerModel.getRoundFixtures(league.career)
    .find((fixture) => fixture.homeId === clubId || fixture.awayId === clubId) ?? null;
}

function clubCanJoin(league, clubId) {
  if (managerForClub(league, clubId)) return false;
  const fixture = currentFixture(league, clubId);
  return !fixture || league.round?.matches[fixture.id]?.match?.status !== "live";
}

function create({ name, seed, roundHours = 24, managerId, displayName, clubId, clubName, now = Date.now(),
  production = false, founding = false }) {
  const duration = founding ? 168 : Number(roundHours);
  if (!founding && !roundHourOptions.has(duration)) throw new LeagueError("Choose a supported matchweek duration.");
  const league = {
    name: cleanName(name, "a league name", 48),
    career: careerModel.createCareer(seed, { production, founding }),
    phase: "lobby",
    hostId: managerId,
    members: {},
    roundHours: duration,
    round: null,
    orders: {},
    createdAt: now,
    ...(founding ? { founding: { lineups: {} } } : {}),
  };
  join(league, { managerId, displayName, clubId, clubName, now });
  return league;
}

function join(league, { managerId, displayName, clubId, clubName, now = Date.now() }) {
  if (league.founding && league.phase !== "lobby") {
    throw new LeagueError("The founding league has filled all eight manager seats.", 409);
  }
  if (league.phase === "running" && now >= league.round.deadlineAt) {
    throw new LeagueError("The current matchweek is closing. Refresh the league before joining.", 409);
  }
  if (typeof managerId !== "string" || !/^[a-z0-9_-]{1,80}$/iu.test(managerId) ||
      ["__proto__", "prototype", "constructor"].includes(managerId) || Object.hasOwn(league.members, managerId)) {
    throw new LeagueError("This invitation has already been used.", 409);
  }
  const club = careerModel.getClub(league.career, clubId);
  if (!club) throw new LeagueError("Choose a club in this league.");
  if (!clubCanJoin(league, clubId)) throw new LeagueError("This club already has a manager or a match in progress.", 409);
  const member = { id: managerId, clubId, name: cleanName(displayName, "a manager name", 32), joinedAt: now };
  if (league.founding && clubName !== undefined) {
    const name = cleanName(clubName, "a club name", 48);
    if (league.career.teams.some((other) => other.id !== clubId && other.name.toLowerCase() === name.toLowerCase())) {
      throw new LeagueError("Choose a different club name. This one is already used in the founding league.", 409);
    }
    const initials = name.split(" ").map((word) => Array.from(word)[0]).join("");
    club.name = name;
    club.shortName = (initials.length >= 3 ? initials : name).slice(0, 3).toUpperCase();
    club.ground = name + " Ground";
  }
  league.members[managerId] = member;
  if (league.founding) {
    rememberLineup(league, clubId, "T20");
    if (managerClubIds(league).length === foundingCalendar().capacity) {
      const calendar = foundingSchedule.schedule(league.career.teams.map(({ id }) => id),
        league.career.seed, league.career.season, now);
      league.career.fixtures = calendar.fixtures;
      league.founding.startsAt = calendar.startsAt;
      league.founding.endsAt = calendar.endsAt;
      startRound(league, now);
    }
  }
  const fixture = currentFixture(league, clubId);
  const prepared = fixture && league.round?.matches[fixture.id]?.prepared;
  if (prepared && !prepared.humanTeamIds.includes(clubId)) prepared.humanTeamIds.push(clubId);
  return member;
}

function lobby(league, clubId) {
  return {
    name: league.name,
    phase: league.phase,
    season: league.career.season,
    round: league.career.round,
    roundHours: league.roundHours,
    hostId: league.hostId,
    ...(league.founding ? { founding: foundingCalendar(league, clubId) } : {}),
    members: Object.values(league.members),
    clubs: league.career.teams.map((club) => ({
      ...publicClub(club),
      managerId: managerForClub(league, club.id)?.id ?? null,
      eligible: clubCanJoin(league, club.id),
    })),
  };
}

function startRound(league, now) {
  league.phase = "running";
  if (league.founding) {
    const [fixture] = careerModel.getRoundFixtures(league.career);
    league.round = { opensAt: now, deadlineAt: fixture.kickoffAt, matches: {},
      orderLockAt: fixture.orderLockAt, kickoffAt: fixture.kickoffAt };
    return;
  }
  const duration = league.roundHours * hourMs;
  league.round = {
    opensAt: now,
    deadlineAt: now + duration,
    matches: {},
    ...(league.career.production ? {
      orderLockAt: now + Math.floor(duration * 0.75),
      kickoffAt: now + Math.floor(duration * 0.80),
    } : {}),
  };
}

function rememberLineup(league, clubId, format) {
  if (!league.founding || format !== "T20") return;
  const current = careerModel.getLineup(league.career, clubId, format);
  if (current.length === 11) league.founding.lineups[clubId] = current.map(({ id }) => id);
  const fixture = currentFixture(league, clubId);
  const entry = fixture && league.round?.matches[fixture.id];
  if (entry) entry.ready = entry.ready.filter((id) => id !== clubId);
}

function defaultLineup(league, clubId, format) {
  const { career } = league;
  const previous = league.founding?.lineups[clubId];
  const excluded = listedPlayers(league, clubId);
  const club = careerModel.getClub(career, clubId);
  if (previous?.length === 11 && previous.every((id) => club.roster.includes(id) && !excluded.has(id))) {
    careerModel.setLineup(career, previous, clubId, format);
  } else {
    careerModel.autoSelect(career, clubId, format, excluded);
  }
}

function installedOrders(league, clubId, format) {
  return league.orders[clubId]?.[format] ?? {
    battingIntent: "Balanced", keeperId: null, bowlingOrder: [], toss: "auto", pitch: null, fieldPreset: "balanced",
  };
}

function validateOrders(league, clubId, value) {
  const format = requireFormat(value?.format);
  const previous = installedOrders(league, clubId, format);
  const next = { ...previous };
  for (const [key, allowed] of [["battingIntent", intents], ["toss", tossChoices], ["pitch", [...pitches, null]],
    ["fieldPreset", ["balanced", "attacking", "boundary"]]]) {
    if (!Object.hasOwn(value, key)) continue;
    if (!allowed.includes(value[key])) throw new LeagueError("Choose valid match orders.");
    next[key] = value[key];
  }
  const roster = careerModel.getClub(league.career, clubId).roster;
  if (Object.hasOwn(value, "keeperId")) {
    const keeperId = value.keeperId || null;
    if (keeperId !== null && !roster.includes(keeperId)) throw new LeagueError("Choose a wicketkeeper from your squad.");
    next.keeperId = keeperId;
  }
  if (Object.hasOwn(value, "bowlingOrder")) {
    const { bowlingOrder } = value;
    if (!Array.isArray(bowlingOrder) || bowlingOrder.length > 11 || new Set(bowlingOrder).size !== bowlingOrder.length ||
        !bowlingOrder.every((id) => roster.includes(id))) throw new LeagueError("Choose different bowlers from your squad.");
    next.bowlingOrder = bowlingOrder;
  }
  (league.orders[clubId] ??= {})[format] = next;
}

function listedPlayers(league, clubId) {
  return new Set(careerModel.getSquad(league.career, clubId)
    .filter((player) => auction.isListed(league, player.id))
    .map((player) => player.id));
}

const catBoostRelease = joinPath(__dirname, "catboost-future.json");

function catBoostCutoff(value) {
  if (value === undefined) return null;
  const cutoff = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(cutoff)) {
    throw new Error("Use a demo game-time cutoff in milliseconds for the future CatBoost profile.");
  }
  return cutoff;
}

const configuredCatBoostAfter = catBoostCutoff(process.env.CREASECRAFT_T20_CATBOOST_AFTER);

function futureCatBoostProfile(league, fixture) {
  if (league.career.production?.engineVersion !== "v2" || fixture.format !== "T20" ||
      (fixture.kind !== "league" && fixture.kind !== "cup")) return undefined;
  const catBoostAfter = existsSync(catBoostRelease)
    ? catBoostCutoff(JSON.parse(readFileSync(catBoostRelease, "utf8")).afterGameTime)
    : configuredCatBoostAfter;
  if (catBoostAfter === null) return undefined;
  // Use the scheduled lock even if the scheduler has not prepared the fixture yet.
  const orderLockAt = Math.min(...[fixture.orderLockAt, league.round?.orderLockAt, league.round?.ordersLockedAt]
    .filter(Number.isFinite));
  if (Number.isFinite(orderLockAt) && orderLockAt > catBoostAfter) return engine.T20_CATBOOST_TRIAL_RULES.version;
}

const matchCoverageRelease = joinPath(__dirname, "match-coverage-future.json");

function futureMatchCoverage(league, fixture) {
  if (league.career.production?.engineVersion !== "v2" ||
      (fixture.kind !== "league" && fixture.kind !== "cup")) return undefined;
  const orderLockAt = Math.min(...[fixture.orderLockAt, league.round?.orderLockAt, league.round?.ordersLockedAt]
    .filter(Number.isFinite));
  if (!Number.isFinite(orderLockAt) || !existsSync(matchCoverageRelease)) return undefined;
  const { fieldingTraceVersion, afterGameTime } = JSON.parse(readFileSync(matchCoverageRelease, "utf8"));
  if (fieldingTraceVersion !== 1 || !Number.isSafeInteger(afterGameTime) || afterGameTime < 0) {
    throw new Error("Future match coverage needs a version and a valid game-time cutoff.");
  }
  return orderLockAt > afterGameTime ? fieldingTraceVersion : undefined;
}

function fixtureMatch(league, fixture, atDeadline = false) {
  const { career } = league;
  const teamIds = [fixture.homeId, fixture.awayId];
  const humanTeamIds = teamIds.filter((id) => managerForClub(league, id));
  const teamControls = {};
  for (const id of teamIds) {
    if (atDeadline && careerModel.getLineup(career, id, fixture.format).length !== 11) {
      defaultLineup(league, id, fixture.format);
    }
    if (!humanTeamIds.includes(id)) continue;
    const planned = installedOrders(league, id, fixture.format);
    const XI = new Set(careerModel.getLineup(career, id, fixture.format).map((player) => player.id));
    const bowlingOrder = planned.bowlingOrder.filter((playerId) => XI.has(playerId));
    teamControls[id] = {
      ...planned,
      keeperId: XI.has(planned.keeperId) ? planned.keeperId : undefined,
      bowlingOrder: bowlingOrder.length ? bowlingOrder : undefined,
    };
  }
  const t20Calibration = futureCatBoostProfile(league, fixture);
  const fieldingTraceVersion = atDeadline ? futureMatchCoverage(league, fixture) : undefined;
  return careerModel.createMatch(career, fixture, {
    ...(t20Calibration ? { t20Calibration } : {}),
    ...(fieldingTraceVersion ? { fieldingTraceVersion } : {}),
    teamControls,
    humanTeamIds,
    pitch: teamControls[fixture.homeId]?.pitch ?? undefined,
  });
}

function lockLineupForFixture(league, clubId, format, now) {
  const fixture = currentFixture(league, clubId);
  if (fixture?.format !== format) return;
  if (league.round?.ordersLockedAt || (league.founding && now >= league.round?.orderLockAt)) {
    throw new LeagueError("Matchweek orders are locked for this fixture.", 409);
  }
  if (league.founding) return;
  const state = league.round?.matches[fixture.id];
  if (state?.match?.status === "live" || (!state?.match && state?.ready.includes(clubId))) {
    throw new LeagueError("Cancel readiness or finish the live fixture before changing its team selection.", 409);
  }
}

function usedInRound(league, playerId, clubId) {
  return Object.values(league.round?.matches ?? {}).some(({ match, prepared }) => {
    const fixture = match ?? prepared;
    return [fixture?.home, fixture?.away].some((team) => team?.id === clubId && team.players.some((player) => player.id === playerId));
  });
}

function withClub(league, clubId, command) {
  const { career } = league;
  const previous = career.managedClubId;
  career.managedClubId = clubId;
  try {
    return command(career);
  } finally {
    career.managedClubId = previous;
  }
}

function careerAction(command) {
  try {
    return command();
  } catch (error) {
    if (error?.constructor === Error) throw new LeagueError(error.message, 409);
    throw error;
  }
}

function applyManagement(league, clubId, action, value, now) {
  const { career } = league;
  if (action === "lineup") {
    const format = requireFormat(value?.format);
    lockLineupForFixture(league, clubId, format, now);
    if (!Array.isArray(value.playerIds)) throw new LeagueError("Send the list of selected players.");
    if (value.playerIds.some((id) => auction.isListed(league, id))) {
      throw new LeagueError("Withdraw a player from auction before adding them to an XI.", 409);
    }
    const lineup = careerAction(() => careerModel.setLineup(career, value.playerIds, clubId, format));
    rememberLineup(league, clubId, format);
    return lineup;
  }
  if (action === "auto-lineup") {
    const format = requireFormat(value);
    lockLineupForFixture(league, clubId, format, now);
    const lineup = careerAction(() => careerModel.autoSelect(career, clubId, format, listedPlayers(league, clubId)));
    rememberLineup(league, clubId, format);
    return lineup;
  }
  if (action === "orders") {
    const format = requireFormat(value?.format);
    lockLineupForFixture(league, clubId, format, now);
    validateOrders(league, clubId, value);
    rememberLineup(league, clubId, format);
    return;
  }

  if ((action === "sign" || action === "release") && auction.isListed(league, value)) {
    throw new LeagueError("This player is listed in the auction.", 409);
  }
  if (action === "release" && usedInRound(league, value, clubId)) {
    throw new LeagueError("Wait for the current matchweek to finish before releasing a player who appeared.", 409);
  }
  return careerAction(() => withClub(league, clubId, (ownedCareer) => {
    switch (action) {
      case "train": return careerModel.trainPlayer(ownedCareer, value?.playerId, value?.focus);
      case "sign": return careerModel.signPlayer(ownedCareer, value);
      case "release": return careerModel.releasePlayer(ownedCareer, value);
      case "scout": return careerModel.scoutPlayer(ownedCareer, value);
      case "upgrade": return careerModel.upgradeFacility(ownedCareer, value);
      case "promote-youth": return careerModel.youthIntake(ownedCareer);
      default: throw new LeagueError("Unknown club action.");
    }
  }));
}

function matchEntry(league, fixtureId) {
  return league.round?.matches[fixtureId] ?? null;
}

function publishMatch(league, fixture, entry) {
  const match = entry.match;
  if (match.status !== "complete" || entry.result) return;
  entry.result = careerModel.recordResult(league.career, fixture, match);
  for (const innings of match.innings) {
    innings.eventCount = innings.events.length;
    innings.events = innings.events.slice(-24);
  }
}

function matchAction(league, clubId, { action, value, fixtureId }, now) {
  if (league.founding && action !== "ready") {
    throw new LeagueError("Scheduled matches follow the league clock. Open the live feed to watch.", 403);
  }
  if (league.phase !== "running") throw new LeagueError("The matchweek is closed.", 409);
  const fixture = currentFixture(league, clubId);
  if (!fixture || fixtureId !== fixture.id || fixture.result) throw new LeagueError("This fixture is not available to your club.", 403);
  let state = matchEntry(league, fixtureId);
  if (action === "ready") {
    if (typeof value !== "boolean") throw new LeagueError("Choose whether your team is ready.");
    if (state?.match || league.round.ordersLockedAt || (league.founding && now >= league.round.orderLockAt)) {
      throw new LeagueError("This fixture’s orders are already locked.", 409);
    }
    if (!state) league.round.matches[fixtureId] = state = { ready: [], match: null };
    if (!value) {
      state.ready = state.ready.filter((id) => id !== clubId);
      return;
    }
    if (careerModel.getLineup(league.career, clubId, fixture.format).length !== 11) {
      throw new LeagueError("Select a full playing XI before declaring your team ready.", 409);
    }
    if (!state.ready.includes(clubId)) state.ready.push(clubId);
    if (league.founding) return;
    const participantIds = [fixture.homeId, fixture.awayId].filter((id) => managerForClub(league, id));
    if (participantIds.every((id) => state.ready.includes(id))) state.match = fixtureMatch(league, fixture);
    return;
  }

  const match = state?.match;
  if (match?.status !== "live") throw new LeagueError("This match is not in progress.", 409);
  const innings = match.innings[match.inningsIndex];
  const batting = innings.teamId === clubId;
  const singleManager = match.humanTeamIds.length === 1;
  const waitingOnFollowOn = match.followOn?.decision === null;
  if (waitingOnFollowOn && action !== "follow-on" && action !== "simulate") {
    throw new LeagueError("Choose whether to enforce the follow-on first.", 409);
  }

  let result;
  switch (action) {
    case "ball":
    case "over":
      if (batting && !singleManager) throw new LeagueError("The fielding manager advances play.", 403);
      result = action === "ball" ? engine.playBall(match) : engine.playOver(match);
      break;
    case "session":
    case "simulate":
      if (!singleManager) throw new LeagueError("Both managers play this fixture one over or delivery at a time.", 403);
      result = action === "session" ? engine.playSession(match) : engine.simulate(match);
      break;
    case "intent":
      if (!batting) throw new LeagueError("Only the batting manager sets intent.", 403);
      if (!intents.includes(value)) throw new LeagueError("Choose a batting intent.");
      result = engine.setBattingIntent(match, value);
      break;
    case "bowler":
      if (batting) throw new LeagueError("Only the fielding manager selects bowlers.", 403);
      if (value === "") {
        result = engine.eligibleBowlers(match).length > 0;
        if (result) innings.nextBowlerId = null;
      } else {
        result = typeof value === "string" && engine.setBowler(match, value);
      }
      break;
    case "declare":
      if (!batting) throw new LeagueError("Only the batting manager may declare.", 403);
      result = engine.declareInnings(match);
      break;
    case "follow-on":
      if (match.followOn?.teamId !== clubId) throw new LeagueError("The leading manager decides on the follow-on.", 403);
      if (typeof value !== "boolean") throw new LeagueError("Choose whether to enforce the follow-on.");
      result = engine.chooseFollowOn(match, value);
      break;
    case "new-ball":
      if (batting) throw new LeagueError("Only the fielding manager may take a new ball.", 403);
      result = engine.takeNewBall(match);
      break;
    default: throw new LeagueError("Unknown match action.");
  }
  if (result === false || result === null || (Array.isArray(result) && result.length === 0)) {
    throw new LeagueError("That tactic is unavailable at the current point in play.", 409);
  }
  publishMatch(league, fixture, state);
}

function waitingFixtures(league) {
  const managed = new Set(managerClubIds(league));
  return careerModel.getRoundFixtures(league.career)
    .filter((fixture) => (managed.has(fixture.homeId) || managed.has(fixture.awayId)) &&
      !fixture.result && matchEntry(league, fixture.id)?.match?.status !== "complete");
}

function fixtureBroadcast(league, fixture) {
  const round = league.round;
  if (!round?.broadcastTiming || !round.kickedOffAt || fixture.result || fixture.round !== league.career.round) return null;
  const match = matchEntry(league, fixture.id)?.match;
  if (!match) return null;
  const cupDeciders = fixture.kind === "cup" ? (completedMatch, observe) => {
    const overs = [];
    careerModel.recordResult(league.career, fixture, completedMatch, {
      onSuperOver: over => overs.push(over),
      onSuperOverDelivery: observe,
    });
    return overs;
  } : undefined;
  return scheduledBroadcast.timeline(match, fixture.kickoffAt, round.broadcastTiming, cupDeciders);
}

function scheduledRoundEnd(league) {
  const { round } = league;
  if (!round.broadcastTiming || !round.kickedOffAt) return round.kickoffAt;
  return careerModel.getRoundFixtures(league.career).reduce((end, fixture) =>
    Math.max(end, fixtureBroadcast(league, fixture)?.completeAt ?? round.kickoffAt), round.kickoffAt);
}

function finishRound(league, now) {
  auction.close(league, now);
  const fixtures = careerModel.getRoundFixtures(league.career);
  const matches = new Map();
  const broadcasts = new Map();
  for (const fixture of fixtures) {
    if (fixture.result) continue;
    const broadcast = fixtureBroadcast(league, fixture);
    if (broadcast) {
      matches.set(fixture.id, broadcast.completedMatch);
      broadcasts.set(fixture.id, scheduledBroadcast.recordReplay(broadcast));
      continue;
    }
    const entry = matchEntry(league, fixture.id);
    const match = entry?.match ?? entry?.prepared ?? fixtureMatch(league, fixture, true);
    if (match.status === "live") engine.simulate(match);
    matches.set(fixture.id, match);
  }
  const settled = { season: league.career.season, round: league.career.round, closedAt: now, phase: "SETTLED" };
  careerModel.playSharedRound(league.career, matches, managerClubIds(league));
  for (const fixture of fixtures) {
    if (broadcasts.has(fixture.id)) fixture.broadcastReplay = broadcasts.get(fixture.id);
  }
  if (league.career.production) league.lastMatchweek = settled;
  if (careerModel.isSeasonComplete(league.career)) {
    if (league.founding) {
      league.founding.championId = careerModel.standings(league.career, "T20", 1)[0].teamId;
      const final = league.career.fixtures.find(({ stage }) => stage === "final");
      league.founding.cupWinnerId = final?.result?.advanceId ?? null;
    }
    league.phase = "offseason";
    league.round = null;
  } else {
    startRound(league, now);
  }
}

function advanceSchedule(league, now) {
  const round = league.round;
  let changed = false;
  if (Number.isFinite(round.orderLockAt) && now >= round.orderLockAt && !round.ordersLockedAt) {
    for (const fixture of careerModel.getRoundFixtures(league.career)) {
      const entry = round.matches[fixture.id] ??= { ready: [], match: null };
      if (!entry.match && !fixture.result) entry.prepared = fixtureMatch(league, fixture, true);
    }
    if (league.founding) round.broadcastTiming = { ...scheduledBroadcast.timing };
    round.ordersLockedAt = now;
    changed = true;
  }
  if (round.ordersLockedAt && now >= round.kickoffAt && !round.kickedOffAt) {
    for (const entry of Object.values(round.matches)) {
      if (!entry.match && entry.prepared) entry.match = entry.prepared;
      delete entry.prepared;
    }
    round.kickedOffAt = now;
    changed = true;
  }
  return changed;
}

function nextDueAt(league) {
  if (league.founding && league.phase === "offseason") {
    return league.founding.endedAt ? foundingCalendar(league).rolloverAt : league.founding.endsAt;
  }
  if (league.phase !== "running") return null;
  if (league.founding) {
    if (!league.round.ordersLockedAt) return league.round.orderLockAt;
    return scheduledRoundEnd(league);
  }
  const marketDue = auction.nextDueAt(league);
  const round = league.round;
  return Math.min(
    round.deadlineAt, marketDue ?? Infinity,
    !round.ordersLockedAt ? round.orderLockAt ?? Infinity : Infinity,
    !round.kickedOffAt ? round.kickoffAt ?? Infinity : Infinity,
  );
}

function foundingTables(career) {
  return careerModel.leagueDivisions(career, "T20").map(tier => [tier, careerModel.standings(career, "T20", tier)]);
}

function foundingDivisionChanges({ career, founding }, tables) {
  if (foundingPyramid.active(founding.pyramid, career.season + 1)) {
    return foundingPyramid.nextPlacements(founding.pyramid, career.season, tables);
  }
  const [first = [], second = []] = tables.map(([, standings]) => standings);
  if (career.season === 1) {
    return first.map(({ teamId }, index) => ({ clubId: teamId, from: 1, to: index < 4 ? 1 : 2, reason: "founding" }));
  }
  return [
    { clubId: second[0].teamId, from: 2, to: 1, reason: "promotion" },
    { clubId: first.at(-1).teamId, from: 1, to: 2, reason: "relegation" },
  ];
}

function rollFoundingLeague(league, now) {
  const { career, founding } = league;
  const tables = foundingTables(career);
  const [first = [], second = []] = tables.map(([, standings]) => standings);
  const pyramidStarts = foundingPyramid.active(founding.pyramid, career.season + 1);
  const pyramidActive = foundingPyramid.active(founding.pyramid, career.season);
  const cupQualifiers = pyramidActive ? [
    ...tables.map(([, standings]) => standings[0]),
    ...tables.slice(0, 3).map(([, standings]) => standings[1]),
  ] : [...first, ...second].slice(0, 8);
  const cupClubIds = cupQualifiers.map(({ teamId }) => teamId);
  if (pyramidStarts) founding.pyramid = foundingPyramid.activate(founding.pyramid, career, careerModel);
  const divisionChanges = foundingDivisionChanges(league, tables);
  careerModel.rollFoundingSeason(career, divisionChanges, { recordTierMoves: pyramidStarts });
  if (pyramidStarts && !pyramidActive) {
    foundingPyramid.seedBots(career, founding.pyramid, careerModel);
    balancePyramidEntry(league, founding.pyramid.anchorClubId);
  }

  const entry = foundingEntry(league);
  const { waitlist, division: entryTier } = entry;
  const strengthOffset = pyramidStarts ? foundingPyramid.strengthOffset(founding.pyramid, entryTier, careerModel) : 0;
  const arrivals = waitlist.slice(0, entry.capacity);
  for (const { managerId, displayName, clubName, clubId = "founding-" + managerId } of arrivals) {
    const club = careerModel.addFoundingClub(career, { id: clubId, name: clubName, division: entryTier, strengthOffset });
    league.members[managerId] = { id: managerId, clubId: club.id, name: displayName, joinedAt: now };
    rememberLineup(league, club.id, "T20");
    divisionChanges.push({ clubId: club.id, from: null, to: entryTier, reason: "joined" });
  }
  founding.waitlist = waitlist.slice(arrivals.length);
  const divisions = (pyramidStarts ? foundingPyramid.tiers : [1, 2]).map((division) => [division,
    career.teams.filter((club) => club.division === division).map(({ id }) => id)]);
  const calendar = foundingSchedule.schedule(career.teams.map(({ id }) => id),
    (career.seed + career.season - 1) >>> 0, career.season, now, { divisions, cupClubIds });
  career.fixtures = calendar.fixtures;
  Object.assign(founding, {
    startsAt: calendar.startsAt, endsAt: calendar.endsAt, endedAt: null,
    championId: null, cupWinnerId: null, divisionChanges,
  });
  league.lastMatchweek = null;
  startRound(league, now);
}

function balancePyramidEntry(league, clubId) {
  if (!careerModel.balanceFoundingLineup(league.career, clubId)) return;
  const order = league.orders[clubId]?.T20;
  if (order) {
    const lineup = careerModel.getLineup(league.career, clubId, "T20");
    const eligible = lineup.filter(player => player.role === "Bowler" || player.role === "All-rounder")
      .sort((first, second) => second.bowling - first.bowling).map(player => player.id);
    if (order.bowlingOrder.length) order.bowlingOrder = [...new Set([...order.bowlingOrder.filter(id => eligible.includes(id)), ...eligible])];
    if (order.keeperId && !lineup.some(({ id }) => id === order.keeperId)) order.keeperId = null;
  }
  rememberLineup(league, clubId, "T20");
}

function advanceFounding(league, now) {
  let changed = false;
  let rolledOver = false;
  for (;;) {
    while (league.phase === "running" && now >= league.round.orderLockAt) {
      const kickoffAt = league.round.kickoffAt;
      changed = advanceSchedule(league, Math.min(now, kickoffAt)) || changed;
      const end = scheduledRoundEnd(league);
      if (now < end) break;
      finishRound(league, end);
      changed = true;
    }
    if (league.phase !== "offseason") return changed;
    if (!league.founding.endedAt && now >= league.founding.endsAt) {
      league.founding.endedAt = league.founding.endsAt;
      changed = true;
    }
    const { rolloverAt } = foundingCalendar(league);
    if (rolledOver || !Number.isFinite(rolloverAt) || now < rolloverAt) return changed;
    rollFoundingLeague(league, rolloverAt);
    rolledOver = true;
    changed = true;
  }
}

function advanceDue(league, now = Date.now()) {
  if (league.founding) return advanceFounding(league, now);
  if (league.phase !== "running") return false;
  if (league.round.deadlineAt <= now) {
    finishRound(league, now);
    return true;
  }
  const marketChanged = auction.advance(league, now);
  return advanceSchedule(league, now) || marketChanged;
}

function act(league, managerId, command, now = Date.now()) {
  const { clubId } = requireMember(league, managerId);
  const { action, value } = command ?? {};
  if (typeof action !== "string") throw new LeagueError("Choose a league action.");
  if (league.phase === "running" && now >= league.round.deadlineAt) {
    throw new LeagueError("The matchweek deadline has passed. Refresh the league to continue.", 409);
  }
  if (action.startsWith("auction-")) {
    if (league.founding) throw new LeagueError("Auctions are unavailable in the founding season.", 403);
    if (league.phase !== "running") throw new LeagueError("Auctions run during matchweeks.", 409);
    return careerAction(() => auction.apply(league, clubId, { action, value }, now));
  }
  if (matchActions.has(action)) return matchAction(league, clubId, command, now);
  if (managementActions.has(action)) {
    if (league.founding && league.phase === "lobby" && !["lineup", "auto-lineup", "orders", "scout"].includes(action)) {
      throw new LeagueError("Training, transfers and club upgrades open when all eight managers have registered.", 403);
    }
    const outcome = applyManagement(league, clubId, action, value, now);
    careerAction(() => auction.assertReservations(league));
    return outcome;
  }
  if (!["start-league", "advance-round", "new-season"].includes(action)) throw new LeagueError("Unknown league action.");
  if (league.founding) throw new LeagueError("The founding league follows its published calendar.", 403);
  if (managerId !== league.hostId) throw new LeagueError("Only the league host can change the calendar.", 403);

  if (action === "start-league") {
    if (league.phase !== "lobby") throw new LeagueError("This league has already started.", 409);
    startRound(league, now);
  } else if (action === "advance-round") {
    if (league.phase !== "running") throw new LeagueError("There is no active matchweek.", 409);
    if (waitingFixtures(league).length) throw new LeagueError("Complete managers' fixtures before advancing early.", 409);
    if (auction.isOpen(league)) throw new LeagueError("Wait for active auction lots to close.", 409);
    finishRound(league, now);
  } else {
    if (league.phase !== "offseason") throw new LeagueError("Finish the current season first.", 409);
    careerModel.newSharedSeason(league.career, managerClubIds(league));
    startRound(league, now);
  }
}

function publicMatch(match, clubId) {
  if (!match) return null;
  const { randomState, seed, managedTeamId, home, away, innings, ...state } = match;
  const publicSide = ({ id, name, players }) => ({
    id,
    name,
    players: players.map((player) => ({ id: player.id, name: player.name })),
  });
  return {
    ...state,
    home: publicSide(home),
    away: publicSide(away),
    innings: innings.map(({ battingIntent, nextBowlerId, ...inning }) => ({
      ...inning,
      ...(clubId === inning.teamId ? { battingIntent } : {}),
      ...(clubId === inning.bowlingTeamId ? { nextBowlerId } : {}),
      eventCount: inning.eventCount ?? inning.events.length,
      events: inning.events.slice(-24),
    })),
  };
}

function fixtureStatus(league, fixture, detailed = false) {
  const { broadcastReplay, ...publicFixture } = fixture;
  const match = fixture.round === league.career.round ? matchEntry(league, fixture.id) : null;
  const fullResult = fixture.result ?? match?.result ?? null;
  let result = fullResult;
  if (result && !detailed) {
    const { lineups, innings, ...summary } = result;
    result = {
      ...summary,
      innings: innings.map(({ teamId, runs, wickets, balls, number, endReason }) => ({ teamId, runs, wickets, balls, number, endReason })),
    };
  }
  return {
    ...publicFixture,
    ...(broadcastReplay ? { replayAvailable: true } : {}),
    ...(!result && match?.match && league.round?.broadcastTiming ? { scheduledLive: true } : {}),
    result,
    status: result ? "complete" : match?.match?.status === "live" ? "live" : match?.ready.length ? "ready" : "scheduled",
  };
}

function fixtureView(league, managerId, fixtureId, now = Date.now()) {
  const { clubId } = requireMember(league, managerId);
  const fixture = league.career.fixtures.find((entry) => entry.id === fixtureId) ??
    (league.founding ? league.career.archives.flatMap(({ fixtures }) => fixtures).find((entry) => entry.id === fixtureId) : null);
  if (!fixture) throw new LeagueError("Fixture not found.", 404);
  const playingForFixture = fixture.homeId === clubId || fixture.awayId === clubId;
  const entry = playingForFixture && fixture.round === league.career.round ? matchEntry(league, fixture.id) : null;
  const broadcast = fixtureBroadcast(league, fixture);
  const spectating = broadcast ? scheduledBroadcast.liveFeed(broadcast, now)
    : fixture.broadcastReplay ? scheduledBroadcast.archivedFeed(fixture.broadcastReplay, fixture.result, fixture.format) : null;
  return {
    fixture: fixtureStatus(league, fixture, true),
    match: broadcast ? null : publicMatch(entry?.match, clubId),
    ready: entry?.ready ?? [],
    ...(spectating ? { spectating } : {}),
  };
}

function publicCups(league, career, competitions) {
  return Object.fromEntries(competitions.filter(({ kind }) => kind === "cup").map(({ id }) => [
    id,
    careerModel.cupBracket(career, id).map(({ id: stageId, name, fixtures }) => ({
      id: stageId, name, fixtures: fixtures.map((row) => fixtureStatus(league, row)),
    })),
  ]));
}

function publicArchives(league) {
  const { career } = league;
  return career.archives.map(({ season, fixtures }) => {
    const summary = career.history.find((entry) => entry.season === season);
    const standings = Object.fromEntries(formats.map((format) => [
      format, Object.entries(summary?.competitions[format]?.divisions ?? {}).map(([id, data]) => {
        const division = id === "open" ? null : Number(id);
        return { division, rows: data.standings.map((row) => ({
          ...row, team: publicClub({ ...careerModel.getClub(career, row.teamId), division }),
        })) };
      }),
    ]));
    const archivedCareer = { ...career, fixtures };
    return {
      season, standings, schedule: fixtures.map((fixture) => fixtureStatus(league, fixture)),
      cups: publicCups(league, archivedCareer, careerModel.getCompetitions(archivedCareer)),
      championId: summary?.competitions.T20?.championId ?? null,
      cupWinnerId: summary?.cups["t20-cup"]?.championId ?? null,
    };
  });
}

function view(league, managerId, now = Date.now()) {
  const { clubId } = requireMember(league, managerId);
  const { career } = league;
  const club = careerModel.getClub(career, clubId);
  const fixture = currentFixture(league, clubId);
  const entry = fixture && matchEntry(league, fixture.id);
  const fixturePitch = fixture ? installedOrders(league, fixture.homeId, fixture.format).pitch
    ?? careerModel.getClub(career, fixture.homeId)?.pitch : null;
  const competitions = careerModel.getCompetitions(career);
  const standings = Object.fromEntries(formats.map((format) => [
    format,
    careerModel.leagueDivisions(career, format).map((division) => ({
      division,
      rows: careerModel.standings(career, format, division).map(({ team, ...row }) => ({ ...row, team: publicClub(team) })),
    })),
  ]));
  const cups = publicCups(league, career, competitions);
  return {
    ...lobby(league, clubId), managerId, clubId, club,
    ...(league.founding?.pyramid?.anchorClubId === clubId && !foundingPyramid.active(league.founding.pyramid, career.season)
      ? { nextTier: 4 } : {}),
    opensAt: league.round?.opensAt ?? null,
    deadlineAt: league.round?.deadlineAt ?? null,
    ...(league.career.production ? {
      matchweek: {
        phase: entry?.result || entry?.match?.status === "complete" ? "FINAL" : entry?.match ? "LIVE"
          : league.round?.ordersLockedAt ? "ORDERS_LOCKED" : league.phase === "offseason" ? "SETTLED" : "OPEN",
        openedAt: league.round?.opensAt ?? null,
        orderLockAt: league.round?.orderLockAt ?? null,
        kickoffAt: league.round?.kickoffAt ?? null,
        closedAt: league.lastMatchweek?.closedAt ?? null,
      },
      lastMatchweek: league.lastMatchweek ?? null,
      finances: careerModel.financialOverview(career, clubId, auction.committed(league, clubId).amount),
      fixturePitch,
      pitchProfile: entry?.match?.pitchProfile ?? entry?.prepared?.pitchProfile ?? careerModel.fixturePitchProfile(career, fixture, fixturePitch),
    } : {}),
    canAdvance: !league.founding && league.phase === "running" && !waitingFixtures(league).length && !auction.isOpen(league),
    waitingFixtureIds: league.phase === "running" ? waitingFixtures(league).map(({ id }) => id) : [],
    fixture: fixture ? fixtureStatus(league, fixture) : null,
    fixtures: careerModel.getRoundFixtures(career).map((row) => fixtureStatus(league, row)),
    schedule: career.fixtures.map((row) => fixtureStatus(league, row)),
    match: publicMatch(entry?.match, clubId),
    ready: entry?.ready ?? [],
    competitions, standings, cups,
    ...(league.founding ? { archives: publicArchives(league) } : {}),
    squad: careerModel.getSquad(career, clubId),
    lineups: club.lineups,
    orders: Object.fromEntries(formats.map((format) => [format, installedOrders(league, clubId, format)])),
    freeAgents: careerModel.getFreeAgents(career).map(({ id, name, age, role, wage }) => ({
      id, name, age, role, wage, signingFee: careerModel.signingFee({ wage }),
      listed: auction.isListed(league, id), report: career.scouting[clubId + ":" + id] ?? null,
    })),
    facilityCosts: Object.fromEntries(Object.keys(club.facilities).map((key) => [key, careerModel.facilityCost(club, key, career)])),
    ledger: career.ledger.filter(({ clubId: id }) => id === clubId).slice(0, 40),
    inbox: career.inbox.filter(({ clubId: id }) => id === clubId).slice(0, 20),
    history: career.history,
    auction: auction.view(league, clubId, now),
  };
}

module.exports = { LeagueError, catalog, foundingCalendar, foundingEntry, planFoundingPyramid, create, join, lobby, act, advanceDue, nextDueAt, fixtureView, view };
