import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import model from "../../../match-centre-data.js";
import "../../../career.js";
import engine from "../../../engine.js";
import scheduled from "../../../scheduled-broadcast.js";

const tee = { id: "one", name: "Tee" };
const dee = { id: "two", name: "Dee" };
const lee = { id: "three", name: "Lee" };
const pace = { id: "pace", name: "R. Pace" };
const spin = { id: "spin", name: "J. Spin" };

function batting(player, runs, balls, striker, fours = 0) {
  return { ...player, runs, balls, fours, sixes: 0, striker };
}

function bowling(player, balls, runs, wickets = 0) {
  return { ...player, runs, balls, wickets, maidens: 0 };
}

function broadcast() {
  const firstBatters = [batting(tee, 0, 0, true), batting(dee, 0, 0, false)];
  const afterBoundary = [batting(tee, 4, 1, true, 1), firstBatters[1]];
  const afterWicket = [batting(lee, 0, 0, true), firstBatters[1]];
  const spec = [
    [0, 1, "0.1", "boundary", true, 4, 4, 0, 1, tee, pace, "Four to the boundary.", afterBoundary, bowling(pace, 1, 4)],
    [0, 2, "0.2", "wide", false, 1, 5, 0, 1, tee, pace, "Wide ball.", afterBoundary, bowling(pace, 1, 5)],
    [0, 3, "0.2", "wicket", true, 0, 5, 1, 2, tee, pace, "Wicket! c Dee b R. Pace.", afterWicket, bowling(pace, 2, 5, 1)],
    ...[3, 4, 5, 6].map((balls, offset) => [
      0, 4 + offset, "0." + balls, "dot", true, 0, 5, 1, balls, lee, pace, "No run.",
      [batting(lee, 0, balls - 2, balls < 6), batting(dee, 0, 0, balls === 6)], bowling(pace, balls, 5, 1),
    ]),
    [0, 8, "1.1", "runs", true, 1, 6, 1, 7, dee, spin, "A leg bye.",
      [batting(lee, 0, 4, true), batting(dee, 0, 1, false)], bowling(spin, 1, 0)],
    [1, 1, "0.1", "boundary", true, 6, 6, 0, 1, pace, tee, "Six over the rope!",
      [batting(pace, 6, 1, true), batting(spin, 0, 0, false)], bowling(tee, 1, 6)],
  ];
  return {
    fixture: { format: "T20", result: { innings: [
      { teamId: "home", runs: 6, balls: 7, wickets: 1,
        batting: [{ name: "Saved final", id: "saved-final", runs: 6, balls: 7 }] },
      { teamId: "away", runs: 6, balls: 1, wickets: 0, batting: [] },
    ] } },
    spectating: {
      complete: true,
      details: {
        toss: { winnerId: "home", winnerName: "Home", decision: "bat" },
        lineups: [{ id: "home", name: "Home", players: [tee, dee, lee] },
          { id: "away", name: "Away", players: [pace, spin] }],
      },
      innings: [
        { teamId: "home", teamName: "Home", runs: 6, balls: 7, wickets: 1, maxBalls: 120, opening: {
          batters: firstBatters, bowler: bowling(pace, 0, 0), partnership: { runs: 0, balls: 0 },
        } },
        { teamId: "away", teamName: "Away", runs: 6, balls: 1, wickets: 0, maxBalls: 120, target: 7 },
      ],
      events: spec.map(([inningsIndex, number, over, kind, legal, runs, score, wickets, balls, batter, bowler, text, batters, figures]) => ({
        inningsIndex, number, over, kind, legal, runs, score, wickets, balls,
        text: bowler.name + " to " + batter.name + ". " + text,
        crease: { batters, bowler: figures },
      })),
    },
  };
}

test("scorecard, over groups, and dismissals use only the deliveries visible at the replay cursor", () => {
  const detail = broadcast();
  const starting = model.build(detail, 0);
  assert.equal(starting.current.runs, 0);
  assert.deepEqual(starting.current.batting.map(row => row.name), ["Tee", "Dee"]);
  assert.equal(starting.highlights.length, 0);
  assert.equal(starting.toss.winnerName, "Home");

  const halfway = model.build(detail, 3);
  assert.equal(halfway.innings.length, 1);
  assert.equal(halfway.current.runs, 5);
  assert.equal(halfway.current.complete, false);
  assert.deepEqual(halfway.current.overs[0].events.map(row => row.token), ["4", "Wd", "W"]);
  assert.deepEqual(halfway.current.lastWicket, {
    name: "Tee", dismissal: "c Dee b R. Pace", runs: 4, balls: 2, score: 5, wickets: 1, over: "0.2",
  });
  assert.equal(halfway.current.events.at(-1).newBatter, "Lee");
  assert.deepEqual(halfway.highlights.map(row => row.label), ["Four", "Wicket"]);

  const current = model.build(detail, 8, { atLiveEdge: true });
  assert.equal(current.current.currentBowler.name, "J. Spin");
  assert.equal(current.current.previousBowler.name, "R. Pace");
  assert.equal(current.current.previousBowler.runs, 5);
  assert.equal(current.current.events.at(-1).newBowler, "J. Spin");
  assert.equal(current.current.currentBowler.runs, 0);
  assert.equal(current.current.extras.legByes, 1);
  assert.equal(current.current.overs[0].legalBalls, 6);
  assert.equal(current.current.overs[0].complete, true);
  assert.equal(current.current.overs[1].complete, false);
  assert.deepEqual(current.current.graph.at(-1), { balls: 7, runs: 6, wickets: 1 });
  assert.equal(current.current.batting.some(row => row.id === "saved-final"), false);
  assert.equal(current.final, false);

  const final = model.build(detail, 9);
  assert.equal(final.previous[0].batting[0].name, "Saved final");
  assert.equal(final.current.teamName, "Away");
  assert.equal(final.current.target, 7);
  assert.equal(final.final, true);
});

test("legacy commentary and captured figures reconcile with actual engine scorecards", () => {
  const career = globalThis.CricketCareer;
  const context = career.createCareer(2027, { founding: true });
  const fixture = { id: "1-1", format: "T20", kind: "league", homeId: context.teams[0].id, awayId: context.teams[1].id };
  const match = career.createMatch(context, fixture);
  const timeline = scheduled.timeline(match, 1700000000000);
  const spectating = scheduled.liveFeed(timeline, timeline.completeAt);
  delete spectating.details;
  for (const event of spectating.events) delete event.delivery;
  const result = engine.simulate(structuredClone(match));
  const shown = model.build({ fixture, spectating });
  for (const [index, innings] of shown.innings.entries()) {
    const saved = result.innings[index];
    assert.equal(innings.runs, saved.runs);
    assert.equal(innings.wickets, saved.wickets);
    assert.equal(innings.balls, saved.balls);
    assert.equal(innings.extras.total, saved.extras.total);
    const played = innings.batting.filter(row => row.started);
    assert.equal(played.length, saved.batting.filter(row => row.started).length);
    for (const row of played) {
      const original = saved.batting.find(player => player.id === row.id);
      for (const field of ["runs", "balls", "fours", "sixes", "dismissal"]) assert.equal(row[field], original[field]);
    }
    for (const row of innings.bowling) {
      const original = saved.bowling.find(player => player.id === row.id);
      for (const field of ["balls", "runs", "wickets", "maidens"]) assert.equal(row[field], original[field]);
    }
  }
});

test("run-outs and wide stumping preserve the correct credit and abbreviated player names", () => {
  const detail = broadcast();
  const bunt = { ...tee, name: "T. O'Reilly" };
  detail.spectating.details.lineups[0].players[0] = bunt;
  for (const player of detail.spectating.innings[0].opening.batters) {
    if (player.id === bunt.id) player.name = bunt.name;
  }
  for (const event of detail.spectating.events.slice(0, 3)) {
    event.text = event.text.replace("to Tee.", "to " + bunt.name + ".");
    event.crease.batters = event.crease.batters.map(player => player.id === bunt.id ? { ...player, name: bunt.name } : player);
  }
  const wicket = detail.spectating.events[2];
  wicket.text = "R. Pace to T. O'Reilly. Wicket! run out (J. Spin).";
  delete wicket.crease.bowler;
  const atWicket = model.build(detail, 3).current;
  assert.equal(atWicket.lastWicket.name, "T. O'Reilly");
  assert.equal(atWicket.lastWicket.dismissal, "run out (J. Spin)");
  assert.equal(atWicket.lastWicket.runs, 4);
  assert.equal(atWicket.lastWicket.balls, 2);
  assert.equal(atWicket.wickets, 1);
  assert.equal(atWicket.currentBowler.name, "R. Pace");
  assert.equal(atWicket.currentBowler.wickets, 0);

  Object.assign(wicket, {
    text: "R. Pace to T. O'Reilly. Wide. Wicket! st Dee b R. Pace.",
    legal: false, runs: 1, score: 6, balls: 1,
  });
  const atStumping = model.build(detail, 3).current;
  assert.equal(atStumping.currentBowler.wickets, 1);
  assert.equal(atStumping.lastWicket.balls, 1);
  assert.equal(atStumping.extras.wides, 2);
});

test("archived results without a replay retain their known scorecard and playing lineups", () => {
  const detail = broadcast();
  delete detail.spectating;
  const old = model.build(detail, 0, { teamNames: { home: "Home", away: "Away" } });
  assert.equal(old.final, true);
  assert.equal(old.events.length, 0);
  assert.equal(old.innings[0].batting[0].name, "Saved final");
  assert.equal(old.lineups[0].name, "Home");
  assert.equal(old.toss, null);
});

test("the wagon wheel and highlights share clipped delivery identities, including repeated over labels", () => {
  const detail = broadcast();
  detail.spectating.fieldingTraceVersion = 1;
  const [boundary, wide, wicket, drop, stop, missed, noBall, legBye, chase] = detail.spectating.events;
  const drive = { shot: "drive", direction: "cover" };
  const defence = { shot: "defence", direction: "midOff" };
  boundary.presentation = drive;
  wide.presentation = drive;
  wicket.presentation = { shot: "defence", direction: "behind" };
  drop.presentation = { ...defence, fielding: "drop", fielder: "J. Spin" };
  drop.fieldingTrace = { kind: "drop", fielderId: spin.id };
  stop.fieldingTrace = { kind: "boundaryStop", fielderId: spin.id };
  stop.presentation = { ...drive, fielding: "boundaryStop", fielder: "J. Spin" };
  Object.assign(stop, { kind: "runs", runs: 2, batRuns: 2, text: "R. Pace to Lee. They run 2." });
  missed.presentation = { shot: "miss", direction: "third" };
  Object.assign(noBall, { kind: "no-ball", legal: false, runs: 5, batRuns: 4, extras: { noBalls: 1 },
    text: "R. Pace to Lee. No-ball. 4 off the bat.", presentation: drive });
  legBye.presentation = drive;
  chase.presentation = { shot: "loft", direction: "straight" };

  const prefix = model.build(detail, 3);
  assert.deepEqual(prefix.events.map(event => event.replayCursor), [1, 2, 3]);
  assert.equal(prefix.events[1].over, prefix.events[2].over);
  assert.deepEqual(prefix.events.map(event => event.shotSector), ["cover", null, "behind"]);
  assert.deepEqual(prefix.highlights.map(event => event.replayCursor), [1, 3]);
  assert.equal(prefix.wagonWheel.find(sector => sector.id === "straight").events.length, 0);

  const full = model.build(detail, 9);
  assert.deepEqual(full.wagonWheel.find(sector => sector.id === "cover").events.map(event => event.replayCursor), [1, 5, 7]);
  assert.equal(full.events[6].batRuns, 4);
  assert.equal(full.events[6].token, "Nb+4");
  assert.equal(full.events[5].shotSector, null);
  assert.equal(full.events[7].shotSector, null);
  assert.deepEqual(full.highlights.map(({ replayCursor, highlightLabel }) => [replayCursor, highlightLabel]), [
    [1, "Four"], [3, "Wicket"], [4, "Dropped catch"], [5, "Boundary stop"], [7, "Four"], [9, "Six"],
  ]);
  assert.equal(chase.replayCursor, undefined);

  delete detail.spectating.fieldingTraceVersion;
  const legacy = model.build(detail, 9);
  assert.deepEqual(legacy.wagonWheel, []);
  assert.deepEqual(legacy.highlights.map(event => event.kind), ["boundary", "wicket", "no-ball", "boundary"]);
  assert.ok(legacy.events.every(event => event.replayCursor === undefined && event.shotSector === undefined && event.highlightLabel === undefined));
});

test("the same model exports a browser global without requiring Node APIs", () => {
  const source = readFileSync(new URL("../../../match-centre-data.js", import.meta.url), "utf8");
  const sandbox = {};
  runInNewContext(source, sandbox);
  assert.equal(typeof sandbox.CricketMatchCentre.build, "function");
  assert.equal(sandbox.CricketMatchCentre.build(broadcast(), 2).current.runs, 5);
});
