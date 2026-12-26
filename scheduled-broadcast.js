"use strict";

const { deflateRawSync, inflateRawSync } = require("node:zlib");
const engine = require("./engine.js");
const { enrichLegacyFeed } = require("./legacy-broadcast-crease.js");

const timing = Object.freeze({ version: 1, deliveryIntervalMs: 5_000, inningsBreakMs: 45_000 });
const timelines = new WeakMap();
const replays = new WeakMap();
const legacyReplays = new WeakMap();

function battingFigures(row, striker, opening = false) {
  return {
    id: row.id, name: row.name, striker,
    runs: opening ? 0 : row.runs,
    balls: opening ? 0 : row.balls,
    fours: opening ? 0 : row.fours,
    sixes: opening ? 0 : row.sixes,
  };
}

function bowlingFigures(row, opening = false) {
  return {
    id: row.id, name: row.name,
    balls: opening ? 0 : row.balls,
    maidens: opening ? 0 : row.maidens,
    runs: opening ? 0 : row.runs,
    wickets: opening ? 0 : row.wickets,
  };
}

function broadcastDetails(match) {
  const { toss, home, away } = match;
  return {
    toss: toss ? { winnerId: toss.teamId, winnerName: toss.teamName, decision: toss.decision } : null,
    lineups: [home, away].map(({ id, name, players }) => ({
      id, name,
      players: players.map(player => ({
        id: player.id, name: player.name,
        ...(player.style ? { bowlStyle: player.style } : {}),
      })),
    })),
  };
}

function deliveryFigures(event, battingRow) {
  const { bowlerId, batRuns, bowlerRuns, extras, dismissal } = event;
  const { id, name, runs, balls, fours, sixes } = battingRow;
  return {
    bowlerId, batRuns, bowlerRuns, extras, dismissal,
    batter: { id, name, runs, balls, fours, sixes, dismissal: battingRow.dismissal },
  };
}

function captureCreases() {
  const deliveries = new WeakMap();
  const statistics = new WeakMap();
  const openings = new WeakMap();
  const previousWickets = new WeakMap();

  function observe(event, inning) {
    const bowler = inning.bowling.find(row => row.id === event.bowlerId);
    const batter = inning.batting.find(row => row.id === event.batterId);
    statistics.set(event, deliveryFigures(event, batter));
    if (!openings.has(inning)) {
      openings.set(inning, {
        batters: inning.batting.slice(0, 2).map(row => battingFigures(row, row.id === event.batterId, true)),
        bowler: bowlingFigures(bowler, true),
        partnership: { runs: 0, balls: 0 },
      });
    }
    if (event.kind === "wicket" && !inning.endReason) {
      previousWickets.set(inning, { runs: event.score, balls: event.balls });
    }
    const previous = previousWickets.get(inning) ?? { runs: 0, balls: 0 };
    deliveries.set(event, {
      batters: [inning.striker, inning.nonStriker]
        .map((index, position) => battingFigures(inning.batting[index], position === 0 && !inning.endReason)),
      bowler: bowlingFigures(bowler),
      partnership: { runs: event.score - previous.runs, balls: event.balls - previous.balls },
    });
  }

  return { deliveries, statistics, openings, observe };
}

function timeline(kickoffMatch, kickoffAt, pace = timing, cupDeciders) {
  const { version, deliveryIntervalMs, inningsBreakMs } = pace;
  if (version !== timing.version || !Number.isSafeInteger(kickoffAt) ||
      !Number.isSafeInteger(deliveryIntervalMs) || deliveryIntervalMs <= 0 ||
      !Number.isSafeInteger(inningsBreakMs) || inningsBreakMs < 0) {
    throw new Error("Scheduled match timing is invalid.");
  }

  // The match prepared at order lock remains unchanged. Only released deliveries
  // are public, and the same seed recreates the timeline after a restart.
  const cached = timelines.get(kickoffMatch);
  if (cached?.kickoffAt === kickoffAt && cached.deliveryIntervalMs === deliveryIntervalMs &&
      cached.inningsBreakMs === inningsBreakMs) return cached;

  const { deliveries, statistics, openings, observe } = captureCreases();
  const completedMatch = engine.simulate(structuredClone(kickoffMatch), observe);
  const deciders = !completedMatch.result?.winnerId && cupDeciders ? cupDeciders(completedMatch, observe) : [];
  const inningsToBroadcast = [completedMatch, ...deciders].flatMap(match => match.innings.map(inning => ({ match, inning })));
  const events = [];
  const deliveryStatistics = [];
  let releasedAt = kickoffAt;
  const innings = inningsToBroadcast.map(({ match, inning }, index) => {
    if (index > 0) releasedAt += inningsBreakMs;
    const startsAt = releasedAt;
    const eventStart = events.length;
    const superOver = match !== completedMatch;
    const maxBalls = superOver ? 6 : (match.overs == null ? null : match.overs * 6);
    for (const event of inning.events) {
      releasedAt += deliveryIntervalMs;
      const { number, runs, score, wickets, balls, text, over, kind, legal, batterId, bowlerId, batRuns, fieldingTrace } = event;
      const crease = deliveries.get(event);
      const figures = statistics.get(event);
      // Older locked matches can regenerate their original broadcast and replay.
      const presentationDetails = match.fieldingTraceVersion === 1
        ? { batterId, bowlerId, batRuns, ...(fieldingTrace ? { fieldingTrace } : {}) }
        : {};
      events.push({
        inningsIndex: index, number, runs, score, wickets, balls, text, over, kind, legal, releasedAt,
        ...presentationDetails,
        crease,
        presentation: engine.describeMatchDelivery(match, inning, event, {
          maxBalls: maxBalls ?? undefined, batterRuns: figures?.batter.runs, bowlerWickets: crease?.bowler?.wickets,
        }),
      });
      deliveryStatistics.push(figures);
    }
    return {
      number: index + 1, teamId: inning.teamId, teamName: inning.teamName,
      ...(superOver ? { superOver: true } : {}),
      target: inning.target,
      maxBalls,
      opening: openings.get(inning),
      startsAt, eventStart, eventEnd: events.length,
    };
  });

  const scheduled = {
    kickoffAt, completeAt: releasedAt, completedMatch, deliveryIntervalMs, inningsBreakMs, events, innings,
    details: broadcastDetails(kickoffMatch), deliveryStatistics,
    ...(kickoffMatch.fieldingTraceVersion === 1 ? { fieldingTraceVersion: 1 } : {}),
  };
  timelines.set(kickoffMatch, scheduled);
  return scheduled;
}

function liveFeed(scheduled, now) {
  return projectFeed(scheduled, now, true);
}

function projectFeed(scheduled, now, includeDetails) {
  if (!Number.isFinite(now)) throw new Error("The scheduled match clock is unavailable.");
  const firstUnreleased = scheduled.events.findIndex(event => event.releasedAt > now);
  const releasedCount = firstUnreleased < 0 ? scheduled.events.length : firstUnreleased;
  const innings = scheduled.innings.filter(inning => inning.startsAt <= now).map(inning => {
    const lastEvent = Math.min(inning.eventEnd, releasedCount) - 1;
    const score = lastEvent >= inning.eventStart ? scheduled.events[lastEvent] : null;
    return {
      number: inning.number, teamId: inning.teamId, teamName: inning.teamName,
      ...(inning.superOver ? { superOver: true } : {}),
      target: inning.target, maxBalls: inning.maxBalls, opening: inning.opening,
      runs: score?.score ?? 0, wickets: score?.wickets ?? 0, balls: score?.balls ?? 0,
    };
  });
  const events = scheduled.events.slice(0, releasedCount);
  return {
    events: includeDetails ? events.map((event, index) => ({
      ...event, delivery: scheduled.deliveryStatistics[index],
    })) : events,
    innings,
    ...(scheduled.fieldingTraceVersion === 1 ? { fieldingTraceVersion: 1 } : {}),
    ...(includeDetails && now >= scheduled.kickoffAt ? { details: scheduled.details } : {}),
    complete: now >= scheduled.completeAt, deliveryIntervalMs: scheduled.deliveryIntervalMs,
    nextDeliveryAt: firstUnreleased < 0 ? null : scheduled.events[firstUnreleased].releasedAt,
  };
}

function recordReplay(scheduled) {
  // Keep each released call with the delivery so the archive renders the same words.
  // Earlier archives can still derive their scorecard from the original event text.
  const finalFeed = projectFeed(scheduled, scheduled.completeAt, false);
  return { version: timing.version, data: deflateRawSync(JSON.stringify(finalFeed)).toString("base64") };
}

function archivedFeed(record, result, format) {
  if (record?.version !== timing.version || typeof record.data !== "string") return null;
  if (replays.has(record)) return withLegacyCreases(replays.get(record), record, result, format);
  try {
    const feed = JSON.parse(inflateRawSync(Buffer.from(record.data, "base64"), { maxOutputLength: 4 * 1024 * 1024 }).toString("utf8"));
    if (!feed?.complete || feed.nextDeliveryAt !== null || !Array.isArray(feed.events) || !Array.isArray(feed.innings)) return null;
    replays.set(record, feed);
    return withLegacyCreases(feed, record, result, format);
  } catch {
    return null;
  }
}

function withLegacyCreases(feed, record, result, format) {
  if (!result || feed.innings.some(inning => inning.opening)) return feed;
  if (!legacyReplays.has(record)) {
    legacyReplays.set(record, enrichLegacyFeed(feed, result, format));
  }
  return legacyReplays.get(record);
}

module.exports = { timing, timeline, liveFeed, recordReplay, archivedFeed };
