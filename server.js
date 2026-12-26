"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes, createHash, timingSafeEqual, randomInt } = require("node:crypto");
const engine = require("./engine.js");
require("./career.js");
const international = require("./international.js");
const leagueGame = require("./league.js");
const competitionStats = require("./competition-stats.js");
const model = globalThis.CricketCareer;

const formats = new Set(["T20", "ODI", "FC", "TEST"]);
const intents = new Set(["Defensive", "Cautious", "Balanced", "Positive", "Aggressive"]);
const codePattern = /^[A-F0-9]{10}$/;
const localHostHeader = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const staticFiles = new Map([
  ["/index.html", "text/html; charset=utf-8"],
  ["/styles.css", "text/css; charset=utf-8"],
  ["/league.css", "text/css; charset=utf-8"],
  ["/matchday.jpg", "image/jpeg"],
  ...["engine", "career", "international", "auction", "online", "match-centre-data", "competition-stats", "league-ui", "app"].map(name => [`/${name}.js`, "text/javascript; charset=utf-8"])
]);
const roomLifetime = 7 * 24 * 60 * 60 * 1000;
const cookieName = "creasecraft_room";
const leagueCookieName = "creasecraft_league";
const leagueSessionSeconds = 180 * 24 * 60 * 60;
const leagueRoundHours = [1, 6, 12, 24, 48, 72];
const leagueSeatKeyPattern = /^[a-f0-9]{48}$/i;
const liveLeagueActions = new Set(["ball", "over", "session", "simulate", "intent", "bowler", "declare", "follow-on", "new-ball"]);
const headers = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new RequestError(status, message);
}

function json(res, status, data, extra = {}) {
  res.writeHead(status, { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra });
  res.end(data === undefined ? undefined : JSON.stringify(data));
}

async function readJson(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) fail(415, "Send JSON.");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) fail(413, "Request is too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail(400, "Invalid JSON.");
  }
}

function readObject(data, allowedFields) {
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).some(key => !allowedFields.includes(key))) {
    fail(400, "Unexpected request data.");
  }
  return data;
}

function cleanName(name) {
  if (typeof name !== "string") fail(400, "Enter a display name.");
  const value = name.normalize("NFC").trim().replace(/ +/g, " ");
  if (!/^[\p{L}\p{M}\p{N} .’'-]{1,24}$/u.test(value)) fail(400, "Enter a display name of up to 24 letters, numbers or common punctuation.");
  return value;
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function newSeat(name, teamId) {
  const token = randomBytes(32).toString("hex");
  return { token, seat: { name, teamId, ready: false, session: digest(token) } };
}

function readSessionToken(req, name) {
  const cookie = req.headers.cookie?.split(";").map(item => item.trim()).find(item => item.startsWith(name + "="));
  const token = cookie?.slice(name.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function matchesDigest(hashed, expected) {
  return typeof expected === "string" && /^[a-f0-9]{64}$/.test(expected)
    && timingSafeEqual(Buffer.from(hashed, "hex"), Buffer.from(expected, "hex"));
}

function authenticate(req, room) {
  const token = readSessionToken(req, cookieName);
  if (!token) return null;
  const hashed = digest(token);
  return ["home", "away"].find(side => matchesDigest(hashed, room[side]?.session)) ?? null;
}

function seatCookie(code, token, secure) {
  const flags = `Path=/api/rooms/${code}; Max-Age=${roomLifetime / 1000}; HttpOnly; SameSite=Strict`;
  return `${cookieName}=${token}; ${flags}${secure ? "; Secure" : ""}`;
}

function leagueCookie(code, token, secure) {
  const flags = `Path=/api/leagues/${code}; Max-Age=${leagueSessionSeconds}; HttpOnly; SameSite=Strict`;
  return `${leagueCookieName}=${token}; ${flags}${secure ? "; Secure" : ""}`;
}

function accountLeagueManager(entry, accountId) {
  if (!accountId) return null;
  return Object.keys(entry.credentials).find(id =>
    Object.hasOwn(entry.league.members, id) && entry.credentials[id].accountId === accountId) ?? null;
}

function demoClockTarget(league, managerId, now) {
  if (league.phase === "lobby") return { kind: "none", reason: "The season calendar has not been published yet." };

  const pending = league.career.fixtures.filter(fixture => !fixture.result && Number.isFinite(fixture.kickoffAt));
  if (league.phase === "running" && pending.some(fixture =>
    fixture.round === league.career.round && fixture.kickoffAt <= now)) {
    return { kind: "none", reason: "Matches are in progress. Open the Match Centre or resume the clock to follow them." };
  }

  const clubId = league.members[managerId].clubId;
  let nextClub = null;
  let nextLeague = null;
  for (const fixture of pending) {
    if (fixture.kickoffAt <= now) continue;
    if (!nextLeague || fixture.kickoffAt < nextLeague.kickoffAt) nextLeague = fixture;
    if ((fixture.homeId === clubId || fixture.awayId === clubId) && (!nextClub || fixture.kickoffAt < nextClub.kickoffAt)) {
      nextClub = fixture;
    }
  }
  const fixture = nextClub ?? nextLeague;
  if (fixture) {
    const kind = nextClub ? "club-match" : "league-match";
    const { id: fixtureId, kickoffAt: at } = fixture;
    return { kind, at, pauseAt: at - 120_000, fixtureId, key: `${kind}:${fixtureId}:${at}` };
  }

  const { rolloverAt } = leagueGame.foundingCalendar(league);
  if (Number.isFinite(rolloverAt) && rolloverAt > now) {
    return { kind: "rollover", at: rolloverAt, pauseAt: rolloverAt, key: `rollover:${rolloverAt}` };
  }
  return { kind: "none", reason: "No upcoming fixture or season rollover is scheduled." };
}

function legacyLeagueManager(req, entry) {
  const token = readSessionToken(req, leagueCookieName);
  if (!token) return null;
  const hashed = digest(token);
  return Object.keys(entry.credentials).find(id =>
    Object.hasOwn(entry.league.members, id) && !entry.credentials[id].accountId
      && matchesDigest(hashed, entry.credentials[id].session)) ?? null;
}

function managerFromAccess(entry, data) {
  const key = typeof data.key === "string" ? data.key.trim() : "";
  const access = leagueSeatKeyPattern.test(key) ? digest(key.toUpperCase()) : null;
  return access && Object.keys(entry.credentials).find(id => {
    const seat = entry.credentials[id];
    return seat.clubId === data.clubId && !seat.accountId
      && Object.hasOwn(entry.league.members, id) && matchesDigest(access, seat.access);
  });
}

function issueLeagueSeat(entry, managerId, clubId, accountId, secureCookies) {
  if (accountId) {
    entry.credentials[managerId] = { clubId, accountId };
    return { body: {}, headers: {} };
  }
  const accessKey = randomBytes(24).toString("hex").toUpperCase();
  const sessionToken = randomBytes(32).toString("hex");
  entry.credentials[managerId] = { clubId, session: digest(sessionToken), access: digest(accessKey) };
  return { body: { accessKey }, headers: { "Set-Cookie": leagueCookie(entry.code, sessionToken, secureCookies) } };
}

function cleanLeagueName(name) {
  const value = typeof name === "string" ? name.normalize("NFC").trim().replace(/ +/g, " ") : "";
  if (!/^[\p{L}\p{M}\p{N} .’'&-]{2,40}$/u.test(value)) fail(400, "Enter a league name of 2 to 40 characters.");
  return value;
}

function cleanFoundingClubName(name) {
  const value = typeof name === "string" ? name.normalize("NFC").trim().replace(/ +/g, " ") : "";
  if (!/^[\p{L}\p{M}\p{N} .’'&-]{2,40}$/u.test(value)) fail(400, "Enter a club name of 2 to 40 characters.");
  return value;
}

function queuedFoundingClub(application, entry) {
  return { clubName: application.clubName, season: entry.season, division: entry.division };
}

function sameMatchweek(first, second) {
  return first.phase === second.phase && first.career.season === second.career.season && first.career.round === second.career.round;
}

function acceptsLeagueRevision(entry, command) {
  if (command.revision === entry.revision) return true;
  const matchRevision = entry.matchRevisions?.[command.fixtureId];
  return liveLeagueActions.has(command.action)
    && Number.isSafeInteger(command.revision) && command.revision < entry.revision
    && Number.isSafeInteger(matchRevision) && matchRevision <= command.revision;
}

function catalog(world, format) {
  const teams = format === "TEST" ? international.nations : world.teams;
  return teams.map(({ id, name, shortName }) => ({ id, name, shortName }));
}

function selectTeam(world, format, id, otherId) {
  const sides = catalog(world, format);
  const selected = id === undefined ? sides.find(team => team.id !== otherId)?.id : id;
  if (typeof selected !== "string" || !sides.some(team => team.id === selected) || selected === otherId) {
    fail(400, "Choose an available team.");
  }
  return selected;
}

function startMatch(world, room) {
  let sides;
  if (room.format === "TEST") {
    const series = international.createSeries({ homeId: room.home.teamId, awayId: room.away.teamId, seed: room.seed, tests: 1 });
    sides = [series.home, series.away].map(side => ({
      id: side.id, name: side.name, players: side.lineup.map(id => side.roster.find(player => player.id === id))
    }));
  } else {
    sides = [room.home, room.away].map(seat => ({
      id: seat.teamId,
      name: model.getClub(world, seat.teamId).name,
      players: model.getLineup(world, seat.teamId, room.format)
    }));
  }

  const [home, away] = sides;
  return engine.createMatch({
    home, away, format: room.format, seed: room.seed, pitch: room.pitch,
    ...(room.engineVersion === "v2" ? { engineVersion: "v2" } : {}),
    managedTeamId: home.id, humanTeamIds: [home.id, away.id]
  });
}

function snapshot(world, room, side) {
  const publicSeat = seat => seat && ({ name: seat.name, teamId: seat.teamId, ready: seat.ready });
  let match = null;
  if (room.match) {
    const { home, away, innings, randomState, seed, ...matchState } = room.match;
    match = {
      ...matchState,
      home: { id: home.id, name: home.name },
      away: { id: away.id, name: away.name },
      innings: innings.map(card => ({ ...card, eventCount: card.events.length, events: card.events.slice(-18) }))
    };
  }
  return {
    code: room.code, revision: room.revision, format: room.format, pitch: room.pitch, you: side,
    home: publicSeat(room.home), away: publicSeat(room.away), teams: catalog(world, room.format), match,
  };
}

function updateRoom(world, room, side, action, value) {
  const player = room[side];
  const opponent = room[side === "home" ? "away" : "home"];
  const match = room.match;
  if (!match) {
    if (action === "team") {
      player.teamId = selectTeam(world, room.format, value, opponent?.teamId);
      player.ready = false;
      return;
    }
    if (action === "ready" && typeof value === "boolean") {
      player.ready = value;
      if (room.home.ready && room.away?.ready) room.match = startMatch(world, room);
      return;
    }
    fail(409, "Wait for both players to be ready.");
  }
  if (match.status !== "live") fail(409, "The match has finished.");
  const active = match.innings[match.inningsIndex];
  const batting = active.teamId === player.teamId;
  const followOn = match.followOn?.eligible && match.followOn.decision == null;
  if (followOn) {
    if (action !== "follow-on" || match.followOn.teamId !== player.teamId || typeof value !== "boolean") {
      fail(403, "The captain with the follow-on decision must act.");
    }
    if (engine.chooseFollowOn(match, value) === false) fail(409, "The follow-on is unavailable.");
    return;
  }
  let ok;
  switch (action) {
    case "ball":
    case "over":
      if (batting) fail(403, "Only the fielding side can advance play.");
      ok = action === "ball" ? engine.playBall(match) : engine.playOver(match);
      break;
    case "intent":
      if (!batting || !intents.has(value)) fail(403, "Only the batting side can set its intent.");
      ok = engine.setBattingIntent(match, value);
      break;
    case "bowler":
      if (batting) fail(403, "Only the fielding side can choose a bowler.");
      if (value === "") {
        if (!engine.eligibleBowlers(match).length) fail(409, "Wait until the next over.");
        active.nextBowlerId = null;
        return;
      }
      ok = typeof value === "string" && engine.setBowler(match, value);
      break;
    case "declare":
      if (!batting) fail(403, "Only the batting side can declare.");
      ok = engine.canDeclare(match) && engine.declareInnings(match);
      break;
    case "new-ball":
      if (batting) fail(403, "Only the fielding side can take a new ball.");
      ok = engine.canTakeNewBall(match) && engine.takeNewBall(match);
      break;
    default:
      fail(400, "Unknown room action.");
  }
  if (ok === false || ok === null) fail(409, "That match action is unavailable.");
}

function readOnlineFiles(dataDir, { strict = false } = {}) {
  const rooms = new Map();
  const leagues = new Map();
  const leagueDir = path.join(dataDir, "leagues");
  const entries = directory => fs.existsSync(directory) ? fs.readdirSync(directory, { withFileTypes: true }) : [];

  for (const entry of entries(dataDir)) {
    const code = entry.name.slice(0, -5);
    if (!entry.isFile() || !entry.name.endsWith(".json") || !codePattern.test(code)) continue;
    try {
      const room = JSON.parse(fs.readFileSync(path.join(dataDir, entry.name), "utf8"));
      if (room.code !== code || !Number.isSafeInteger(room.revision)) throw new Error("Invalid room save.");
      rooms.set(code, room);
    } catch {
      if (strict) throw new Error(`Could not import saved room ${code}.`);
      console.error(`Could not load saved room ${code}.`);
    }
  }

  for (const entry of entries(leagueDir)) {
    const code = entry.name.slice(0, -5);
    if (!entry.isFile() || !entry.name.endsWith(".json") || !codePattern.test(code)) continue;
    try {
      const saved = JSON.parse(fs.readFileSync(path.join(leagueDir, entry.name), "utf8"));
      if (saved.code !== code || !Number.isSafeInteger(saved.revision) || !saved.league?.members || !saved.credentials) {
        throw new Error("Invalid league save.");
      }
      leagues.set(code, saved);
    } catch {
      if (strict) throw new Error(`Could not import saved league ${code}.`);
      console.error("A saved online league could not be loaded.");
    }
  }
  return { rooms, leagues };
}

function createFileStorage(dataDir) {
  const leagueDir = path.join(dataDir, "leagues");
  fs.mkdirSync(leagueDir, { recursive: true, mode: 0o700 });
  return {
    ...readOnlineFiles(dataDir),
    write(kind, entry) {
      const directory = kind === "league" ? leagueDir : dataDir;
      const destination = path.join(directory, `${entry.code}.json`);
      const staging = path.join(directory, `${entry.code}.tmp`);
      fs.writeFileSync(staging, JSON.stringify(entry), { mode: 0o600 });
      fs.renameSync(staging, destination);
    },
    removeRoom(code) {
      fs.rmSync(path.join(dataDir, `${code}.json`), { force: true });
    },
  };
}

function createGameApplication({ dataDir = path.join(__dirname, "online-data"), secureCookies = false, clock = Date.now, storage = createFileStorage(dataDir), production = false } = {}) {
  const { rooms, leagues } = storage;
  const requestLimits = new Map();
  const world = model.createCareer(104719);
  let pending = Promise.resolve();

  function serialize(operation) {
    const result = pending.then(operation);
    pending = result.catch(() => {});
    return result;
  }

  async function persistLeague(entry) {
    await storage.write("league", entry);
    leagues.set(entry.code, entry);
  }

  async function refreshLeague(entry, now) {
    const due = leagueGame.nextDueAt(entry.league);
    if (!Number.isFinite(due) || due > now) return entry;
    const updated = { ...entry, league: structuredClone(entry.league) };
    if (production) model.enableProduction(updated.league.career);
    if (!leagueGame.advanceDue(updated.league, now)) return entry;
    updated.revision++;
    if (!sameMatchweek(entry.league, updated.league)) updated.matchRevisions = {};
    else if (updated.league.round?.kickedOffAt && !entry.league.round?.kickedOffAt) {
      const started = Object.entries(updated.league.round.matches)
        .filter(([id, state]) => state.match && !entry.league.round.matches[id]?.match)
        .map(([id]) => [id, updated.revision]);
      updated.matchRevisions = { ...entry.matchRevisions, ...Object.fromEntries(started) };
    }
    await persistLeague(updated);
    return updated;
  }

  function leagueSnapshot(entry, managerId, now) {
    const accountLinked = Boolean(entry.credentials[managerId]?.accountId);
    const demoTarget = production && entry.league.founding && accountLinked && typeof clock.runUntil === "function"
      ? demoClockTarget(entry.league, managerId, now) : null;
    return {
      ...leagueGame.view(entry.league, managerId, now), code: entry.code, revision: entry.revision,
      accountLinked,
      ...(entry.league.founding ? { gameTime: leagueGameTime(now) } : {}),
      ...(demoTarget ? { demoClockTarget: demoTarget } : {}),
    };
  }

  function leagueGameTime(now) {
    const speed = clock.getSpeed?.();
    if (speed === undefined) return { now, running: clock.isRunning?.() ?? true };
    const pauseAt = clock.getPauseAt?.();
    return { now, running: speed > 0, speed, ...(pauseAt !== undefined ? { pauseAt } : {}) };
  }

  async function persist(room) {
    room.updatedAt = Date.now();
    await storage.write("room", room);
    rooms.set(room.code, room);
  }

  async function prune() {
    const expiry = Date.now() - roomLifetime;
    for (const room of rooms.values()) {
      if (room.updatedAt > expiry) continue;
      await storage.removeRoom(room.code);
      rooms.delete(room.code);
    }
  }

  function limitLobby(req) {
    const now = Date.now();
    for (const [key, record] of requestLimits) if (record.until <= now) requestLimits.delete(key);
    const key = req.socket.remoteAddress;
    const record = requestLimits.get(key) ?? { count: 0, until: now + 60_000 };
    if (++record.count > 25) fail(429, "Too many lobby attempts. Try again in a minute.");
    requestLimits.set(key, record);
  }

  function availableLeagueCode() {
    let code;
    do { code = randomBytes(5).toString("hex").toUpperCase(); } while (leagues.has(code));
    return code;
  }

  async function handleFounding(req, res, requestBody, { accountId, accountsRequired }) {
    const enabled = Boolean(production && accountsRequired);
    const now = clock();
    if (req.method === "POST") {
      if (!enabled) fail(503, "Founding league registration opens when account sign-in is configured.");
      if (!accountId) fail(401, "Sign in to register for the founding league.");
      limitLobby(req);
    } else if (req.method !== "GET") {
      fail(405, "Unsupported request.");
    }
    const cohort = Array.from(leagues.values()).find((entry) => entry.league.founding);
    const saved = cohort ? await refreshLeague(cohort, now) : null;
    const league = saved?.league;
    const existingManager = saved ? accountLeagueManager(saved, accountId) : null;
    const entry = leagueGame.foundingEntry(league);
    const existingApplication = accountId && !existingManager ? entry.waitlist.find(({ managerId }) =>
      saved.credentials[managerId]?.accountId === accountId) : null;
    const canQueue = Boolean(enabled && league && league.phase !== "lobby" && entry.waitlist.length < entry.capacity);
    if (req.method === "GET") {
      json(res, 200, {
        ...leagueGame.foundingCalendar(league),
        gameTime: leagueGameTime(now),
        accountsRequired: true,
        enabled,
        season: league?.career.season ?? 1,
        startingBudget: model.startingClubBudget(league?.career),
        lowestDivision: entry.division,
        members: league ? Object.keys(league.members).length : 0,
        phase: league?.phase === "offseason" ? "complete" : league?.phase === "running" ? "scheduled" : "registration",
        canQueue,
        ...(canQueue || existingApplication ? { entrySeason: entry.season, entryDivision: entry.division } : {}),
        ...(existingApplication ? { queued: queuedFoundingClub(existingApplication, entry) } : {}),
        ...(existingManager ? { code: saved.code } : {}),
      });
      return true;
    }
    if (existingManager) {
      json(res, 200, leagueSnapshot(saved, existingManager, now));
      return true;
    }
    if (existingApplication) {
      json(res, 200, { queued: queuedFoundingClub(existingApplication, entry) });
      return true;
    }

    const data = readObject(requestBody, ["clubName", "displayName"]);
    const clubName = cleanFoundingClubName(data.clubName);
    const displayName = cleanName(data.displayName);
    let managerId;
    do { managerId = randomBytes(12).toString("hex"); } while (Object.hasOwn(saved?.credentials ?? {}, managerId));
    if (league && league.phase !== "lobby") {
      if (!canQueue) fail(409, "The lowest division has filled its places for the next season.");
      const clubNames = [...league.career.teams.map(team => team.name), ...entry.waitlist.map(item => item.clubName)];
      if (clubNames.some(name => name.toLowerCase() === clubName.toLowerCase())) {
        fail(409, "Choose a different club name. This one is already used in the league.");
      }
      const clubId = "founding-" + managerId;
      const application = { managerId, clubId, clubName, displayName, requestedAt: now };
      const updated = structuredClone(saved);
      (updated.league.founding.waitlist ??= []).push(application);
      issueLeagueSeat(updated, managerId, clubId, accountId, secureCookies);
      updated.revision++;
      await persistLeague(updated);
      json(res, 201, { queued: queuedFoundingClub(application, entry) });
      return true;
    }

    const taken = new Set(Object.values(league?.members ?? {}).map((member) => member.clubId));
    const available = (league?.career.teams ?? leagueGame.catalog()).filter(({ id }) => !taken.has(id));
    if (!available.length) fail(409, "The founding league is full.");
    const club = available[randomInt(available.length)];
    const options = { managerId, displayName, clubId: club.id, clubName, now };
    let registered;
    if (saved) {
      registered = structuredClone(saved);
      leagueGame.join(registered.league, options);
      registered.revision++;
    } else {
      registered = {
        code: availableLeagueCode(), revision: 1, credentials: {},
        league: leagueGame.create({
          ...options, name: "Founding T20 League", seed: randomInt(1, 2147483647), founding: true, production: true,
        }),
      };
    }
    issueLeagueSeat(registered, managerId, club.id, accountId, secureCookies);
    await persistLeague(registered);
    json(res, 201, leagueSnapshot(registered, managerId, now));
    return true;
  }

  async function handleLeague(req, res, url, requestBody, identity) {
    const method = req.method;
    const route = url.pathname;
    const { accountId, accountsRequired } = identity;
    if (route === "/api/leagues/founding") return handleFounding(req, res, requestBody, identity);
    if (route === "/api/leagues/founding/clock") {
      if (!production || !accountsRequired || (typeof clock.setSpeed !== "function" && typeof clock.runUntil !== "function")) {
        fail(404, "Demo clock controls are unavailable.");
      }
      if (method !== "POST") fail(405, "Unsupported request.");
      if (!accountId) fail(401, "Sign in to control the demo clock.");
      const founding = Array.from(leagues.values()).find(entry => entry.league.founding);
      const managerId = founding && accountLeagueManager(founding, accountId);
      if (!managerId) fail(403, "Register a demo club to control the clock.");
      const { speed, action, fixtureId, key } = readObject(requestBody, ["speed", "action", "fixtureId", "key"]);
      if (action === "next-event" && speed === undefined && fixtureId === undefined && typeof key === "string") {
        if (typeof clock.runUntil !== "function") fail(404, "Running to a league event is unavailable.");
        const { league } = await refreshLeague(founding, clock());
        const now = clock();
        const target = demoClockTarget(league, managerId, now);
        if (target.kind === "none") fail(409, target.reason);
        if (target.key !== key) fail(409, "The next league event changed. Refresh the calendar and try again.");
        if (target.pauseAt <= now) fail(409, "The next match starts in less than two minutes. Resume the clock to watch it.");
        await clock.runUntil(target.pauseAt);
        json(res, 200, leagueGameTime(clock()));
        return true;
      }
      if (action === "next-match" && speed === undefined && typeof fixtureId === "string" && key === undefined) {
        if (typeof clock.runUntil !== "function") fail(404, "Running to a match is unavailable.");
        const { league } = await refreshLeague(founding, clock());
        const clubId = league.members[managerId].clubId;
        const fixtures = league.career.fixtures.filter(fixture => !fixture.result && Number.isFinite(fixture.kickoffAt) &&
          (fixture.homeId === clubId || fixture.awayId === clubId));
        const now = clock();
        if (fixtures.some(fixture => fixture.id === fixtureId && fixture.kickoffAt <= now)) {
          fail(409, "That match has started. Open the Match Centre to watch it.");
        }
        const next = fixtures.reduce((earliest, fixture) =>
          fixture.kickoffAt > now && (!earliest || fixture.kickoffAt < earliest.kickoffAt) ? fixture : earliest, null);
        if (!next) fail(409, "Your club has no upcoming fixture on the published calendar.");
        if (next.id !== fixtureId) fail(409, "Your next fixture changed. Refresh the calendar and try again.");
        const liveCupIds = new Set(fixtures.filter(fixture => fixture.kind === "cup" && fixture.kickoffAt <= now)
          .map(fixture => fixture.id));
        const earlierCup = league.career.fixtures.some(fixture => !fixture.result &&
          fixture.kickoffAt > now && fixture.kickoffAt < next.kickoffAt &&
          (liveCupIds.has(fixture.homeFrom) || liveCupIds.has(fixture.awayFrom)));
        if (earlierCup) fail(409, "Your current cup result could determine an earlier fixture. Try again after it finishes.");
        await clock.runUntil(next.kickoffAt - 120_000);
        json(res, 200, leagueGameTime(clock()));
        return true;
      }
      if (action !== undefined || fixtureId !== undefined || key !== undefined) fail(400, "Choose a valid demo clock action.");
      if (typeof clock.setSpeed !== "function") fail(404, "Demo clock speed controls are unavailable.");
      try {
        await clock.setSpeed(speed);
      } catch (error) {
        if (error instanceof RangeError) fail(400, "Choose one of the listed demo clock speeds.");
        throw error;
      }
      json(res, 200, leagueGameTime(clock()));
      return true;
    }
    if (route === "/api/leagues") {
      if (method === "GET") {
        json(res, 200, { teams: leagueGame.catalog(), roundHours: leagueRoundHours, accountsRequired: Boolean(accountsRequired) });
        return true;
      }
      if (method !== "POST") fail(405, "Unsupported request.");
      if (accountsRequired && !accountId) fail(401, "Sign in to create an online league.");
      limitLobby(req);
      const { name, displayName, clubId, roundHours = 24 } = readObject(requestBody, ["name", "displayName", "clubId", "roundHours"]);
      if (!leagueRoundHours.includes(roundHours)) fail(400, "Choose a supported round length.");
      const now = clock();
      const code = availableLeagueCode();
      const managerId = randomBytes(12).toString("hex");
      const league = leagueGame.create({
        name: cleanLeagueName(name), seed: randomInt(1, 2147483647), roundHours, now, managerId,
        displayName: cleanName(displayName), clubId, production,
      });
      const entry = { code, revision: 1, league, credentials: {} };
      const seat = issueLeagueSeat(entry, managerId, league.members[managerId].clubId, accountId, secureCookies);
      await persistLeague(entry);
      json(res, 201, { ...leagueSnapshot(entry, managerId, now), ...seat.body }, seat.headers);
      return true;
    }

    const address = /^\/api\/leagues\/([A-F0-9]{10})(?:\/(lobby|join|resume|claim|actions|access-key|stats|fixtures\/[A-Za-z0-9-]{1,48}))?$/.exec(route);
    if (!address) return false;
    const [, code, endpoint] = address;
    let data;
    if (method === "POST") {
      const fields = new Map([
        ["join", ["displayName", "clubId"]], ["resume", ["clubId", "key"]],
        ["claim", ["clubId", "key"]],
        ["actions", ["revision", "action", "value", "fixtureId"]], ["access-key", []]
      ]).get(endpoint);
      if (!fields) fail(405, "Unsupported request.");
      if (["join", "resume", "claim"].includes(endpoint)) limitLobby(req);
      data = readObject(requestBody, fields);
    }
    const saved = leagues.get(code);
    if (!saved) fail(404, "League not found.");
    const now = clock();
    const accountManager = accountLeagueManager(saved, accountId);
    if (method === "GET" && endpoint === "lobby") {
      if (saved.league.founding && !accountManager) fail(404, "League not found.");
      limitLobby(req);
      json(res, 200, { ...leagueGame.lobby(saved.league), code });
      return true;
    }
    if (saved.league.founding && ["resume", "claim", "access-key"].includes(endpoint)) {
      fail(409, "Sign in with the account registered for this club.");
    }
    const legacyManager = saved.league.founding ? null : legacyLeagueManager(req, saved);
    const managerId = accountManager ?? legacyManager;
    if (!managerId && (method !== "POST" || !["join", "resume", "claim"].includes(endpoint))) {
      fail(401, "Join or resume this league to continue.");
    }
    if (method === "GET" && endpoint === "stats") {
      const { career, members } = saved.league;
      json(res, 200, competitionStats.collect(career, url.searchParams.get("season"), url.searchParams.get("competition"), members[managerId]?.clubId));
      return true;
    }
    const entry = await refreshLeague(saved, now);
    if (method === "POST" && endpoint === "join") {
      if (managerId) {
        json(res, 200, leagueSnapshot(entry, managerId, now));
        return true;
      }
      if (entry.league.founding) fail(409, "Register through the Founding T20 League.");
      if (accountsRequired && !accountId) fail(401, "Sign in to claim a club in this league.");
      const id = randomBytes(12).toString("hex");
      const updated = structuredClone(entry);
      leagueGame.join(updated.league, { managerId: id, displayName: cleanName(data.displayName), clubId: data.clubId, now });
      const seat = issueLeagueSeat(updated, id, updated.league.members[id].clubId, accountId, secureCookies);
      updated.revision++;
      await persistLeague(updated);
      json(res, 201, { ...leagueSnapshot(updated, id, now), ...seat.body }, seat.headers);
      return true;
    }
    if (method === "POST" && endpoint === "claim") {
      if (!accountId) fail(401, "Sign in to link an existing club.");
      const requestedProof = Object.hasOwn(data, "key") || Object.hasOwn(data, "clubId");
      const provedId = requestedProof ? managerFromAccess(entry, data) : legacyManager;
      if (accountManager) {
        if (provedId && provedId !== accountManager) fail(409, "Your account already manages a club in this league.");
        json(res, 200, leagueSnapshot(entry, accountManager, now));
        return true;
      }
      if (!provedId) fail(401, "Resume the existing club or enter its access key.");
      const original = entry.credentials[provedId];
      const updated = {
        ...entry, revision: entry.revision + 1,
        credentials: { ...entry.credentials, [provedId]: { clubId: original.clubId, accountId } },
      };
      await persistLeague(updated);
      json(res, 200, leagueSnapshot(updated, provedId, now));
      return true;
    }
    if (method === "POST" && endpoint === "resume") {
      const id = managerFromAccess(entry, data);
      if (!id) fail(401, "The club and access key did not match.");
      const token = randomBytes(32).toString("hex");
      const updated = { ...entry, credentials: { ...entry.credentials, [id]: { ...entry.credentials[id], session: digest(token) } } };
      await persistLeague(updated);
      json(res, 200, leagueSnapshot(updated, id, now), { "Set-Cookie": leagueCookie(code, token, secureCookies) });
      return true;
    }
    if (method === "POST" && endpoint === "access-key") {
      if (entry.credentials[managerId].accountId) fail(409, "This club is linked to your account.");
      const accessKey = randomBytes(24).toString("hex").toUpperCase();
      const updated = { ...entry, credentials: { ...entry.credentials, [managerId]: { ...entry.credentials[managerId], access: digest(accessKey) } } };
      await persistLeague(updated);
      json(res, 200, { accessKey });
      return true;
    }
    if (method === "GET" && !endpoint) {
      if (url.searchParams.get("after") === String(entry.revision)) json(res, 204);
      else json(res, 200, leagueSnapshot(entry, managerId, now));
      return true;
    }
    if (method === "GET" && endpoint?.startsWith("fixtures/")) {
      json(res, 200, leagueGame.fixtureView(entry.league, managerId, endpoint.slice("fixtures/".length), now));
      return true;
    }
    if (method === "POST" && endpoint === "actions") {
      if (typeof data.action !== "string" || !/^[a-z-]{1,36}$/.test(data.action)
        || data.fixtureId !== undefined && (typeof data.fixtureId !== "string" || !/^[A-Za-z0-9-]{1,48}$/.test(data.fixtureId))) {
        fail(400, "Choose a valid league action.");
      }
      if (!acceptsLeagueRevision(entry, data)) fail(409, "The league has updated. Review the latest state and try again.");
      const updated = { ...entry, league: structuredClone(entry.league) };
      if (production) model.enableProduction(updated.league.career);
      leagueGame.act(updated.league, managerId, { action: data.action, value: data.value, fixtureId: data.fixtureId }, now);
      updated.revision++;
      if (!sameMatchweek(entry.league, updated.league)) updated.matchRevisions = {};
      else if (data.fixtureId && (data.action === "ready" || liveLeagueActions.has(data.action))) {
        updated.matchRevisions = { ...entry.matchRevisions, [data.fixtureId]: updated.revision };
      }
      await persistLeague(updated);
      json(res, 200, leagueSnapshot(updated, managerId, now));
      return true;
    }
    fail(405, "Unsupported request.");
  }

  async function routeRequest(req, res, url, requestBody, identity) {
      const rawPath = url.pathname;
      const method = req.method;
      if (method === "GET" && rawPath === "/api/status") {
        json(res, 200, { formats: Object.fromEntries([...formats].map(format => [format, catalog(world, format)])) });
        return;
      }
      if ((rawPath === "/api/leagues" || rawPath.startsWith("/api/leagues/")) && await handleLeague(req, res, url, requestBody, identity)) return;
      if (method === "POST" && rawPath === "/api/rooms") {
        limitLobby(req);
        const { name: suppliedName, format, teamId, pitch = "Balanced" } = readObject(requestBody, ["name", "format", "teamId", "pitch"]);
        const name = cleanName(suppliedName);
        if (!formats.has(format) || !["Balanced", "Green", "Dry", "Flat"].includes(pitch)) fail(400, "Choose a valid format and pitch.");
        await prune();
        if (rooms.size >= 32) fail(503, "The server is at its room limit.");
        const home = newSeat(name, selectTeam(world, format, teamId));
        let code;
        do { code = randomBytes(5).toString("hex").toUpperCase(); } while (rooms.has(code));
        const room = { code, revision: 1, home: home.seat, away: null, pitch, format, seed: randomInt(1, 2147483647), match: null,
          ...(production ? { engineVersion: "v2" } : {}) };
        await persist(room);
        json(res, 201, snapshot(world, room, "home"), { "Set-Cookie": seatCookie(code, home.token, secureCookies) });
        return;
      }

      const roomRoute = /^\/api\/rooms\/([A-F0-9]{10})(?:\/(join|actions))?$/.exec(rawPath);
      if (roomRoute) {
        const [, code, endpoint] = roomRoute;
        const data = method === "POST" && endpoint === "join"
          ? readObject(requestBody, ["name", "teamId"])
          : method === "POST" && endpoint === "actions" ? readObject(requestBody, ["revision", "action", "value"]) : null;
        const room = rooms.get(code);
        if (!room || room.updatedAt + roomLifetime <= Date.now()) fail(404, "Room not found.");
        const side = authenticate(req, room);
        if (method === "POST" && endpoint === "join") {
          if (side) { json(res, 200, snapshot(world, room, side)); return; }
          limitLobby(req);
          if (room.away) fail(409, "This room already has two players.");
          const away = newSeat(cleanName(data.name), selectTeam(world, room.format, data.teamId, room.home.teamId));
          const updated = { ...room, away: away.seat, revision: room.revision + 1 };
          await persist(updated);
          json(res, 201, snapshot(world, updated, "away"), { "Set-Cookie": seatCookie(code, away.token, secureCookies) });
          return;
        }
        if (!side) fail(401, "Join this room to view or play it.");
        if (method === "GET" && !endpoint) {
          if (url.searchParams.get("after") === String(room.revision)) { json(res, 204); return; }
          json(res, 200, snapshot(world, room, side));
          return;
        }
        if (method === "POST" && endpoint === "actions") {
          if (data.revision !== room.revision) fail(409, "The room has updated. Try again once it refreshes.");
          const updated = structuredClone(room);
          updateRoom(world, updated, side, data.action, data.value);
          updated.revision++;
          await persist(updated);
          json(res, 200, snapshot(world, updated, side));
          return;
        }
        fail(405, "Unsupported request.");
      }

      const staticPath = rawPath === "/" ? "/index.html" : rawPath;
      if ((method === "GET" || method === "HEAD") && staticFiles.has(staticPath)) {
        const bytes = await fs.promises.readFile(path.join(__dirname, staticPath.slice(1)));
        res.writeHead(200, { ...headers, "Content-Type": staticFiles.get(staticPath), "Content-Length": bytes.length, "Cache-Control": "no-cache" });
        res.end(method === "HEAD" ? undefined : bytes);
        return;
      }
      fail(404, "Page not found.");
  }

  async function handle(req, res, identity = {}) {
    try {
      if (!secureCookies && !localHostHeader.test(req.headers.host ?? "")) fail(400, "Use the local game address.");
      const url = new URL(req.url, "http://localhost");
      let requestBody;
      if (req.method === "POST") {
        const expectedOrigin = `${secureCookies ? "https" : "http"}://${req.headers.host}`;
        if ((req.headers.origin && req.headers.origin !== expectedOrigin) || req.headers["sec-fetch-site"] === "cross-site") {
          fail(403, "Use the game from the same site.");
        }
        if (/^\/api\/(?:rooms(?:\/[A-F0-9]{10}\/(?:join|actions))?|leagues(?:\/founding(?:\/clock)?|\/[A-F0-9]{10}\/(?:join|resume|claim|actions|access-key))?)$/.test(url.pathname)) {
          requestBody = await readJson(req);
        }
      }
      if (url.pathname.startsWith("/api/")) await serialize(() => routeRequest(req, res, url, requestBody, identity));
      else await routeRequest(req, res, url, requestBody, identity);
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (error instanceof RequestError || error instanceof leagueGame.LeagueError) json(res, error.status, { error: error.message });
      else {
        const reference = randomBytes(4).toString("hex");
        console.error(`Creasecraft request failed (${reference}): ${error.code ?? error.name}`);
        json(res, 500, { error: `The server could not complete the request. Reference ${reference}.` });
      }
    }
  }

  let scheduled = false;
  const scheduleTimer = setInterval(() => {
    if (scheduled) return;
    scheduled = true;
    void serialize(async () => {
      const now = clock();
      for (const entry of leagues.values()) {
        try {
          await refreshLeague(entry, now);
        } catch {
          console.error("A scheduled online league update failed.");
        }
      }
    }).finally(() => { scheduled = false; });
  }, 5000);
  scheduleTimer.unref();
  return {
    handle,
    async close() {
      clearInterval(scheduleTimer);
      await pending;
    },
  };
}

function createGameServer(options) {
  const game = createGameApplication(options);
  const server = http.createServer({ requestTimeout: 10_000, headersTimeout: 8000, maxHeaderSize: 8192 }, game.handle);
  server.once("close", () => { void game.close(); });
  return server;
}

if (require.main === module) {
  const host = process.env.CREASECRAFT_HOST ?? "127.0.0.1";
  const port = Number(process.env.CREASECRAFT_PORT ?? 8787);
  const secureCookies = process.env.CREASECRAFT_SECURE_COOKIES === "1";
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Choose a valid CREASECRAFT_PORT.");
  if (!secureCookies && host !== "127.0.0.1" && host !== "::1") {
    throw new Error("Remote access requires HTTPS termination and CREASECRAFT_SECURE_COOKIES=1.");
  }
  createGameServer({ dataDir: process.env.CREASECRAFT_DATA, secureCookies }).listen(port, host, () => {
    const address = host.includes(":") ? `[${host}]` : host;
    console.log(`Creasecraft listening on http://${address}:${port}`);
  });
}

module.exports = { createGameApplication, createGameServer, readOnlineFiles, headers };
