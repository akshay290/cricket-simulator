(function (root) {
  "use strict";

  const battingFields = ["runs", "balls", "fours", "sixes"];
  const bowlingFields = ["balls", "maidens", "runs", "wickets", "wides", "noBalls"];
  const extraFields = ["wides", "noBalls", "byes", "legByes"];
  const scheduledBalls = { T20: 120, ODI: 300 };
  const shotSectors = [
    ["straight", "Straight"], ["midOn", "Mid-on"], ["midwicket", "Midwicket"],
    ["squareLeg", "Square leg"], ["fineLeg", "Fine leg"], ["behind", "Behind the keeper"],
    ["third", "Third"], ["point", "Point"], ["cover", "Cover"], ["midOff", "Mid-off"],
  ];
  const rows = value => Array.isArray(value) ? value : [];
  const identity = player => player?.id ?? player?.name;
  const zeros = fields => Object.fromEntries(fields.map(field => [field, 0]));

  function findPlayer(players, name) {
    if (!name) return null;
    const matching = players.filter(player => player.name === name);
    return matching.length === 1 ? matching[0] : null;
  }

  function playerRow(table, player, fields) {
    if (!player?.name) return null;
    const key = identity(player);
    if (!table.has(key)) table.set(key, { id: player.id, name: player.name, ...zeros(fields) });
    return table.get(key);
  }

  function mergeFigures(row, snapshot, fields) {
    for (const field of fields) {
      if (Number.isFinite(snapshot?.[field])) row[field] = snapshot[field];
    }
  }

  function addFigures(row, figures, fields) {
    for (const field of fields) {
      row[field] = Number.isFinite(row[field]) && Number.isFinite(figures?.[field])
        ? row[field] + figures[field] : null;
    }
  }

  function commentaryNames(text) {
    // Match the engine's outcome wording after the names, so initials don't split a name.
    const line = /^(.+?) to (.+?)\. ((?:No run\.|They take |They run |Four to |Six over |Wide(?: ball)?\.|No-ball\.|Wicket! |A (?:leg )?bye\.|\d+ (?:wides|(?:leg )?byes|off the bat)\.).*)$/.exec(text ?? "");
    return line ? { bowlerName: line[1], batterName: line[2], outcome: line[3] } : {};
  }

  function parseDelivery(event, outcome = "", enhancedCoverage = false) {
    const recorded = event.delivery;
    const recordedBatRuns = recorded?.batRuns ?? (enhancedCoverage ? event.batRuns : undefined);
    const recordedExtras = recorded?.extras ?? (enhancedCoverage ? event.extras : undefined);
    const dismissal = recorded?.batter?.dismissal ?? /^.*?Wicket! (.+)\.$/.exec(outcome)?.[1] ?? null;
    const extras = zeros(extraFields);
    if (recordedExtras) {
      for (const field of extraFields) extras[field] = recordedExtras[field] ?? 0;
    } else {
      if (/^Wide(?: ball)?\./.test(outcome)) extras.wides = 1;
      else if (event.kind === "wide") extras.wides = Number(/^(\d+) wides\./.exec(outcome)?.[1] ?? event.runs);
      if (/^No-ball\./.test(outcome)) extras.noBalls = Number(/(\d+) penalty runs\./.exec(outcome)?.[1] ?? 1);
      else if (event.kind === "no-ball") extras.noBalls = event.runs - (recordedBatRuns ?? 0);
      extras.byes = Number(/(?:^| )(\d+) byes\./.exec(outcome)?.[1] ?? Number(/(?:^| )A bye\./.test(outcome)));
      extras.legByes = Number(/(?:^| )(\d+) leg byes\./.exec(outcome)?.[1] ?? Number(/(?:^| )A leg bye\./.test(outcome)));
    }
    const extraRuns = extraFields.reduce((total, key) => total + extras[key], 0);
    const batRuns = recordedBatRuns ?? (
      event.kind === "dot" || event.kind === "wicket" || event.kind === "wide" ? 0
        : event.kind === "no-ball" ? Number(/(\d+) off the bat\./.exec(outcome)?.[1] ?? 0)
          : Number.isFinite(event.runs) ? event.runs - extraRuns : null
    );
    if (!Number.isFinite(batRuns) || batRuns < 0 || batRuns + extraRuns !== event.runs ||
        Boolean(event.legal) !== !(extras.wides || extras.noBalls)) return { dismissal };

    return { extras, batRuns, bowlerRuns: recorded?.bowlerRuns ?? event.runs - extras.byes - extras.legByes, dismissal };
  }

  function outcomeTag(event, values) {
    const extras = values.extras ?? {};
    if (event.kind === "wicket") return { token: "W", tone: "wicket", label: "Wicket" };
    if (extras.wides || event.kind === "wide") return { token: event.runs > 1 ? String(event.runs) + "Wd" : "Wd", tone: "extra", label: "Wide" };
    if (extras.noBalls || event.kind === "no-ball") return { token: values.batRuns ? "Nb+" + values.batRuns : "Nb", tone: "extra", label: "No-ball" };
    if (extras.byes || extras.legByes) return { token: String(event.runs) + (extras.legByes ? "Lb" : "B"), tone: "extra", label: extras.legByes ? "Leg bye" : "Bye" };
    if (event.kind === "boundary") return { token: String(event.runs), tone: "boundary", label: event.runs === 6 ? "Six" : "Four" };
    return { token: String(event.runs), tone: event.runs ? "run" : "dot", label: event.runs ? String(event.runs) + (event.runs === 1 ? " run" : " runs") : "Dot ball" };
  }

  function shotSector(event, parsed) {
    const { shot, direction } = event.presentation ?? {};
    if (!shot || shot === "leave" || shot === "miss" || !shotSectors.some(([id]) => direction === id)) return null;
    if (!Number.isFinite(parsed.batRuns) || parsed.extras.wides) return null;
    return event.legal && !parsed.extras.byes && !parsed.extras.legByes || parsed.batRuns > 0 ? direction : null;
  }

  function highlightLabel(event) {
    if (event.kind === "wicket") return "Wicket";
    if (event.batRuns === 6 || event.kind === "boundary" && event.runs === 6) return "Six";
    if (event.batRuns === 4 || event.kind === "boundary") return "Four";
    if (event.fieldingTrace?.kind === "drop") return "Dropped catch";
    if (event.fieldingTrace?.kind === "boundaryStop") return "Boundary stop";
    return null;
  }

  function matchLineups(detail, feed, result, teamName) {
    if (rows(feed?.details?.lineups).length) return feed.details.lineups;
    const sides = [detail.match?.home, detail.match?.away].filter(Boolean);
    if (sides.length) return sides;
    const scorecards = rows(result?.innings);
    const teamIds = Object.keys(result?.lineups ?? {});
    for (const { teamId } of scorecards) {
      if (!teamIds.some(id => String(id) === String(teamId))) teamIds.push(teamId);
    }
    return teamIds.flatMap(id => {
      const batting = rows(scorecards.find(innings => String(innings.teamId) === String(id))?.batting);
      const bowling = rows(scorecards.find(innings => String(innings.teamId) !== String(id))?.bowling);
      const names = new Map([...batting, ...bowling].map(row => [String(row.id), row.name]));
      const ids = rows(result?.lineups?.[id]);
      const playerIds = ids.length ? ids : batting.map(player => player.id);
      const players = playerIds.filter(playerId => names.has(String(playerId)))
        .map(playerId => ({ id: playerId, name: names.get(String(playerId)) }));
      return players.length ? [{ id, name: teamName(id), players }] : [];
    });
  }

  function summarizeInning(frame, index, revealed, completed, scorecard, battingXI, bowlingXI, format, enhancedCoverage) {
    const batting = new Map();
    const bowling = new Map();
    const overs = [];
    const events = [];
    const graph = [{ balls: 0, runs: 0, wickets: 0 }];
    let extras = { ...zeros(extraFields), total: 0 };
    let crease = frame.opening ?? null;
    let currentBowler = crease?.bowler ?? null;
    let previousBowler = null;
    let lastWicket = null;
    let over = null;
    let overCharge = 0;

    for (const batter of rows(crease?.batters)) {
      playerRow(batting, batter, battingFields).started = true;
    }
    for (const event of revealed) {
      const names = commentaryNames(event.text);
      const parsed = parseDelivery(event, names.outcome, enhancedCoverage);
      const previousPair = rows(crease?.batters);
      const nextPair = rows(event.crease?.batters);
      const byBatter = event.delivery?.batter ?? (enhancedCoverage ? battingXI.find(player => player.id === event.batterId) : null)
        ?? findPlayer(previousPair, names.batterName)
        ?? findPlayer(battingXI, names.batterName) ?? (names.batterName ? { name: names.batterName } : null);
      const byBowler = event.crease?.bowler ?? (enhancedCoverage ? bowlingXI.find(player => player.id === event.bowlerId) : null)
        ?? findPlayer(bowlingXI, names.bowlerName)
        ?? (names.bowlerName ? { id: event.delivery?.bowlerId, name: names.bowlerName } : null);
      const nextBatter = event.kind === "wicket" && previousPair.length
        ? nextPair.find(player => !previousPair.some(previous => identity(previous) === identity(player))) : null;
      const arrival = byBowler && (!events.length || identity(byBowler) !== identity(currentBowler)) ? byBowler.name : null;
      const shown = { ...event, ...outcomeTag(event, parsed), batterName: byBatter?.name ?? names.batterName,
        bowlerName: byBowler?.name ?? names.bowlerName, newBatter: nextBatter?.name, newBowler: arrival,
        batRuns: parsed.batRuns };
      if (enhancedCoverage) {
        shown.shotSector = shotSector(event, parsed);
        shown.highlightLabel = highlightLabel(shown);
      }
      const ballsBeforeDelivery = event.balls - Number(event.legal);
      const overNumber = Math.floor(Math.max(0, ballsBeforeDelivery) / 6) + 1;
      if (!over || over.number !== overNumber) {
        over = { number: overNumber, events: [], runs: 0, legalBalls: 0, complete: false };
        overs.push(over);
        overCharge = 0;
      }
      over.events.push(shown);
      over.runs += event.runs;
      overCharge = Number.isFinite(parsed.bowlerRuns) ? overCharge + parsed.bowlerRuns : NaN;
      over.legalBalls += Number(event.legal);
      over.score = event.score;
      over.wickets = event.wickets;
      over.complete = over.legalBalls === 6;

      if (extras && parsed.extras) {
        addFigures(extras, parsed.extras, extraFields);
        extras.total += event.runs - parsed.batRuns;
      } else {
        extras = null;
      }
      const batter = playerRow(batting, byBatter, battingFields);
      if (batter) {
        batter.started = true;
        const positiveBatRuns = Number.isFinite(parsed.batRuns);
        addFigures(batter, positiveBatRuns ? {
          runs: parsed.batRuns,
          balls: Number(event.legal || (parsed.extras.noBalls > 0 && parsed.batRuns > 0)),
          fours: Number(parsed.batRuns === 4),
          sixes: Number(parsed.batRuns === 6),
        } : null, battingFields);
        mergeFigures(batter, event.delivery?.batter, battingFields);
        if (event.kind === "wicket") batter.dismissal = parsed.dismissal ?? "Out";
      }
      for (const player of nextPair) {
        const row = playerRow(batting, player, battingFields);
        row.started = true;
        mergeFigures(row, player, battingFields);
      }
      if (event.kind === "wicket") {
        lastWicket = { name: byBatter?.name ?? names.batterName, dismissal: parsed.dismissal,
          runs: batter?.runs, balls: batter?.balls, score: event.score, wickets: event.wickets, over: event.over };
      }

      const bowler = playerRow(bowling, byBowler, bowlingFields);
      if (bowler) {
        addFigures(bowler, {
          balls: Number(event.legal),
          runs: parsed.bowlerRuns,
          wickets: event.kind === "wicket" && !parsed.dismissal ? null
            : Number(event.kind === "wicket" && !/^run[ -]out\b/i.test(parsed.dismissal)),
          maidens: 0,
          wides: parsed.extras?.wides,
          noBalls: parsed.extras?.noBalls,
        }, bowlingFields);
        const lastBallKnown = event.crease?.bowler;
        if (over.complete && !Number.isFinite(lastBallKnown?.maidens)) {
          // Byes and leg byes do not count against a bowler's maiden.
          if (!Number.isFinite(overCharge)) bowler.maidens = null;
          else if (Number.isFinite(bowler.maidens) && overCharge === 0) bowler.maidens += 1;
        }
        mergeFigures(bowler, lastBallKnown, bowlingFields);
        if (identity(currentBowler) !== identity(bowler)) previousBowler = currentBowler;
        currentBowler = { ...bowler };
      }

      crease = event.crease ?? null;
      over.batters = nextPair.map(player => ({ ...batting.get(identity(player)), ...player }));
      over.bowler = currentBowler;
      events.push(shown);
      graph.push({ balls: event.balls, runs: event.score, wickets: event.wickets });
    }
    if (completed && !frame.superOver) {
      for (const player of battingXI) playerRow(batting, player, battingFields);
    }
    const atCrease = rows(crease?.batters).find(player => player.striker);
    const batted = [...batting.values()].map(player => ({ ...player, started: Boolean(player.started),
      striker: !completed && identity(atCrease) === identity(player), dismissal: player.dismissal ?? null }));
    const last = revealed.at(-1);
    return {
      index, number: frame.number ?? index + 1, teamId: frame.teamId, teamName: frame.teamName, superOver: Boolean(frame.superOver),
      runs: last?.score ?? scorecard?.runs ?? 0, wickets: last?.wickets ?? scorecard?.wickets ?? 0, balls: last?.balls ?? scorecard?.balls ?? 0,
      target: frame.target ?? scorecard?.target ?? null, maxBalls: frame.maxBalls ?? (frame.superOver ? 6 : scheduledBalls[format] ?? null),
      crease, currentBowler, previousBowler, lastWicket, events, overs, complete: completed, graph,
      batting: scorecard?.batting ?? batted,
      bowling: scorecard?.bowling?.filter(row => row.balls || row.wides || row.noBalls || row.runs || row.wickets) ?? [...bowling.values()],
      extras: scorecard?.extras ?? extras,
    };
  }

  function build(detail = {}, cursor, { atLiveEdge = false, teamNames = {} } = {}) {
    detail = detail ?? {};
    const feed = detail.spectating;
    const enhancedCoverage = feed?.fieldingTraceVersion === 1;
    const fixture = detail.fixture;
    const result = fixture?.result;
    const allowedEvents = rows(feed?.events);
    const end = Math.max(0, Math.min(allowedEvents.length, Number.isInteger(cursor) ? cursor : allowedEvents.length));
    const byInning = new Map();
    for (let index = 0; index < end; index++) {
      const event = allowedEvents[index];
      if (!byInning.has(event.inningsIndex)) byInning.set(event.inningsIndex, []);
      byInning.get(event.inningsIndex).push(enhancedCoverage ? { ...event, replayCursor: index + 1 } : event);
    }
    const frames = rows(feed?.innings);
    const isTail = end === allowedEvents.length;
    const final = !feed ? Boolean(result) : Boolean(feed.complete && isTail);
    const activeIndex = atLiveEdge && isTail ? frames.length - 1 : Math.max(0, allowedEvents[end - 1]?.inningsIndex ?? 0);
    const teamName = id => teamNames[id] ?? frames.find(frame => String(frame.teamId) === String(id))?.teamName
      ?? [detail.match?.home, detail.match?.away].find(team => team && String(team.id) === String(id))?.name ?? (id == null ? null : String(id));
    const lineups = matchLineups(detail, feed, result, teamName);
    const lineup = id => rows(lineups.find(side => String(side.id) === String(id))?.players);
    const visibleFrames = feed ? frames.slice(0, activeIndex + 1) : rows(result?.innings);
    const innings = visibleFrames.map((frame, index) => {
      const shown = byInning.get(index) ?? [];
      const last = shown.at(-1);
      const maxBalls = frame.maxBalls ?? (frame.superOver ? 6 : scheduledBalls[fixture?.format]);
      const completed = final || index < activeIndex
        || Boolean(last && (last.balls === maxBalls || last.wickets >= (frame.superOver ? 2 : 10)
          || Number.isFinite(frame.target) && last.score >= frame.target));
      const saved = frame.superOver || !completed ? null : rows(result?.innings)[index];
      const scorecard = saved && saved.teamId === frame.teamId && (!feed || (
        saved.runs === last?.score && saved.balls === last?.balls && saved.wickets === last?.wickets
      )) ? saved : null;
      const opponent = lineups.find(side => String(side.id) !== String(frame.teamId));
      const name = frame.teamName ?? teamName(frame.teamId);
      return summarizeInning({ ...frame, teamName: name }, index, shown, completed, scorecard,
        lineup(frame.teamId), rows(opponent?.players), fixture?.format, enhancedCoverage);
    });
    const events = innings.flatMap(inningsFrame => inningsFrame.events);
    const toss = feed?.details?.toss ?? (detail.match?.toss ? {
      winnerId: detail.match.toss.teamId, winnerName: detail.match.toss.teamName, decision: detail.match.toss.decision,
    } : null);
    const wagonWheel = enhancedCoverage ? shotSectors.map(([id, label]) => ({ id, label, events: [] })) : [];
    const wheelBySector = new Map(wagonWheel.map(sector => [sector.id, sector]));
    for (const event of events) {
      if (event.shotSector) wheelBySector.get(event.shotSector)?.events.push(event);
    }
    return {
      current: innings.at(-1) ?? null, previous: innings.slice(0, -1), innings, toss, lineups, events, final,
      available: allowedEvents.length,
      highlights: enhancedCoverage ? events.filter(event => event.highlightLabel)
        : events.filter(event => event.kind === "wicket" || event.kind === "boundary" || event.batRuns === 4 || event.batRuns === 6),
      wagonWheel,
    };
  }

  const matchCentre = { build };
  if (typeof module === "object" && module.exports) module.exports = matchCentre;
  else root.CricketMatchCentre = matchCentre;
})(globalThis);
