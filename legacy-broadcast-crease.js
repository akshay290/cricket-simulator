"use strict";

const battingFields = ["runs", "balls", "fours", "sixes"];
const bowlingFields = ["balls", "maidens", "runs", "wickets", "wides", "noBalls"];
const limitedOversBalls = { T20: 120, ODI: 300 };

function identity({ id, name }) {
  return { id, name };
}

function blankRow(player, fields) {
  return { ...identity(player), ...Object.fromEntries(fields.map(field => [field, 0])) };
}

function matchCommentary(event, batters, bowlers) {
  const matches = [];
  for (const batter of batters) {
    for (const bowler of bowlers) {
      const prefix = `${bowler.name} to ${batter.name}. `;
      if (event.text.startsWith(prefix)) matches.push({ batter, bowler, outcome: event.text.slice(prefix.length) });
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

function deliveryFigures(event, outcome) {
  const wicket = /^(?:(Wide|No-ball)\. )?Wicket! (run out|(?:b |lbw b |c |st ).+)\.$/.exec(outcome);
  const wide = /^(?:Wide ball|(\d+) wides)\.$/.exec(outcome);
  const extra = /^(?:No-ball\.(?: (\d+) penalty runs\.)?(?: (\d+) off the bat\.)?)?(?: ?(?:A (leg )?bye|(\d+) (leg )?byes)\.)?(?: Free hit to follow\.)?$/.exec(outcome);
  let batRuns = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let completedRuns = 0;
  if (wicket && event.kind === "wicket") {
    wides = wicket[1] === "Wide" ? 1 : 0;
    noBalls = wicket[1] === "No-ball" ? event.runs : 0;
  } else if (wide && event.kind === "wide") {
    wides = Number(wide[1] ?? 1);
    completedRuns = wides >= 5 ? 0 : wides - 1;
  } else if (extra && (outcome.startsWith("No-ball.") || /bye/.test(outcome))) {
    noBalls = outcome.startsWith("No-ball.") ? Number(extra[1] ?? 1) : 0;
    batRuns = Number(extra[2] ?? 0);
    byes = extra[3] || extra[4] || /^A bye\.| A bye\./.test(outcome) ? Number(extra[4] ?? 1) : 0;
    if (event.kind !== (noBalls ? "no-ball" : "runs")) return null;
    completedRuns = batRuns + byes < 4 ? batRuns + byes : 0;
  } else if (event.kind === "dot" && outcome === "No run.") {
    // A legal dot has no scoring components.
  } else if (event.kind === "boundary" && (outcome === "Four to the boundary." || outcome === "Six over the rope!")) {
    batRuns = event.runs;
    if (batRuns !== (outcome === "Four to the boundary." ? 4 : 6)) return null;
  } else if (event.kind === "runs" && /^(They take a single\.|They run [23]\.)$/.test(outcome)) {
    completedRuns = batRuns = outcome === "They take a single." ? 1 : Number(outcome[9]);
  } else {
    return null;
  }
  if (event.legal !== !(wides || noBalls) || event.runs !== batRuns + wides + noBalls + byes) return null;
  return { batRuns, wides, noBalls, bowlerRuns: event.runs - byes, completedRuns, bowlerWicket: Boolean(wicket && wicket[2] !== "run out") };
}

function sameFigures(rows, saved, fields) {
  return rows.every((row, index) => fields.every(field => row[field] === saved[index][field]));
}

function reconstruct(events, inning, scorecard, validateScorecard) {
  const batting = scorecard.batting.map(player => blankRow(player, battingFields));
  const bowling = scorecard.bowling.map(player => blankRow(player, bowlingFields));
  const statsAtBall = [];
  const namesAtBall = [];
  let pair = batting.slice(0, 2);
  let nextIndex = 2;
  let striker = pair[0];
  let score = 0;
  let wickets = 0;
  let balls = 0;
  let overRuns = 0;
  let partnership = { runs: 0, balls: 0 };
  let exact = true;
  for (const [index, event] of events.entries()) {
    const delivery = matchCommentary(event, pair, bowling);
    if (!delivery) return null;
    const { batter, bowler, outcome } = delivery;
    const figures = deliveryFigures(event, outcome);
    const isWicket = event.kind === "wicket";
    const last = index === events.length - 1;
    if (isWicket) {
      pair = pair.filter(player => player !== batter);
      if (!last && batting[nextIndex]) pair.push(batting[nextIndex++]);
    }
    namesAtBall.push({ batters: pair.map(identity), bowler: identity(bowler) });
    if (!exact) continue;
    if (!figures || batter !== striker) {
      exact = false;
      continue;
    }
    score += event.runs;
    balls += Number(event.legal);
    wickets += Number(isWicket);
    if (score !== event.score || balls !== event.balls || wickets !== event.wickets) {
      exact = false;
      continue;
    }
    batter.runs += figures.batRuns;
    batter.balls += Number(event.legal || (figures.noBalls > 0 && figures.batRuns > 0));
    batter.fours += Number(figures.batRuns === 4);
    batter.sixes += Number(figures.batRuns === 6);
    bowler.runs += figures.bowlerRuns;
    bowler.balls += Number(event.legal);
    bowler.wickets += Number(figures.bowlerWicket);
    bowler.wides += figures.wides;
    bowler.noBalls += figures.noBalls;
    overRuns += figures.bowlerRuns;
    partnership.runs += event.runs;
    partnership.balls += Number(event.legal);
    const overComplete = event.legal && balls % 6 === 0;
    if (overComplete) {
      if (overRuns === 0) bowler.maidens += 1;
      overRuns = 0;
    }
    if (isWicket) {
      striker = last ? null : batting[nextIndex - 1];
      partnership = { runs: 0, balls: 0 };
    } else if (!last && figures.completedRuns % 2 !== 0) {
      striker = pair.find(player => player !== striker);
    }
    if (!last && overComplete) striker = pair.find(player => player !== striker);
    const { wides, noBalls, ...bowlingRow } = bowler;
    statsAtBall.push({
      batters: pair.map(player => ({ ...player, striker: player === striker })),
      bowler: { ...bowlingRow },
      ...(pair.length === 2 ? { partnership: { ...partnership } } : {}),
    });
  }
  const totalsMatch = score === inning.runs && balls === inning.balls && wickets === inning.wickets;
  const scorecardMatches = !validateScorecard || (
    sameFigures(batting, scorecard.batting, battingFields) && sameFigures(bowling, scorecard.bowling, bowlingFields)
  );
  return exact && totalsMatch && scorecardMatches ? statsAtBall : namesAtBall;
}

function enrichLegacyFeed(feed, result, format) {
  if (!Array.isArray(feed?.events) || !Array.isArray(feed.innings) || !Array.isArray(result?.innings)) return feed;
  const events = feed.events.slice();
  const byInnings = new Map();
  for (const [index, event] of events.entries()) {
    if (!Number.isSafeInteger(event.inningsIndex) || typeof event.text !== "string") return feed;
    if (!byInnings.has(event.inningsIndex)) byInnings.set(event.inningsIndex, []);
    byInnings.get(event.inningsIndex).push(index);
  }
  const innings = feed.innings.map((inning, index) => {
    const scorecard = inning.superOver ? result.innings.find(row => row.teamId === inning.teamId) : result.innings[index];
    if (scorecard?.teamId !== inning.teamId || scorecard.batting?.length < 2 || !Array.isArray(scorecard.batting) ||
        !Array.isArray(scorecard.bowling)) return inning;
    if (!inning.superOver && ["runs", "wickets", "balls"].some(field => inning[field] !== scorecard[field])) return inning;
    const indexes = byInnings.get(index) ?? [];
    const crease = reconstruct(indexes.map(i => events[i]), inning, scorecard, !inning.superOver);
    if (!crease) return inning;
    indexes.forEach((eventIndex, i) => { events[eventIndex] = { ...events[eventIndex], crease: crease[i] }; });
    const maxBalls = inning.superOver ? 6 : limitedOversBalls[format];
    const previous = feed.innings[index - 1];
    const target = inning.superOver ? (previous?.superOver && (index - result.innings.length) % 2 === 1 ? previous.runs + 1 : null)
      : scorecard.target;
    return {
      ...inning,
      opening: {
        batters: scorecard.batting.slice(0, 2).map((player, i) => ({ ...blankRow(player, battingFields), striker: i === 0 })),
        partnership: { runs: 0, balls: 0 },
      },
      ...(Number.isSafeInteger(target) && target > 0 ? { target } : {}),
      ...(maxBalls ? { maxBalls } : {}),
    };
  });
  return { ...feed, events, innings };
}

module.exports = { enrichLegacyFeed };
