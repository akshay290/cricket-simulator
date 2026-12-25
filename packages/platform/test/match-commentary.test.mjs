import assert from 'node:assert/strict';
import test from 'node:test';
import engine from '../../../engine.js';
import scheduled from '../../../scheduled-broadcast.js';
import matchCentre from '../../../match-centre-data.js';

const ball = {
  inningsIndex: 0, number: 19, legal: true, over: '2.5', batter: 'Rohan Shah', batterId: 'shah',
  bowler: 'Samira Patel', bowlerId: 'patel', kind: 'boundary', runs: 6, batRuns: 6, score: 42,
  wickets: 0, balls: 17, freeHit: false, text: 'Samira Patel to Rohan Shah. Six over the rope!',
};
const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

test('Detailed calls keep the recorded result and derive repeatable shot and carry detail', () => {
  const original = structuredClone(ball);
  const context = { format: 'T20', boundaryMetres: 71, batterRuns: 53 };
  const call = engine.describeDelivery(ball, context);
  assert.deepEqual(engine.describeDelivery(structuredClone(ball), context), call);
  assert.deepEqual(ball, original);
  assert(call.shot && call.direction && call.timing && typeof call.controlled === 'boolean');
  assert(call.carryMetres > 71 && call.carryMetres <= 124);
  assert.match(call.text, /Six\. Estimated carry \d+ m\./);
  assert.equal(call.note, 'Rohan Shah reaches 50.');
  assert.equal(engine.describeDelivery({ ...ball, batRuns: undefined }, context).text, ball.text);
});

test('Extras and dismissals keep their recorded runs and fielder in the call', () => {
  const noBall = { ...ball, legal: false, kind: 'no-ball', runs: 5, batRuns: 4, extras: { ...extras, noBalls: 1 } };
  const call = engine.describeDelivery(noBall, { format: 'ODI', fielder: 'Nina Iqbal' });
  assert.match(call.text, /Called a no-ball\./);
  assert.match(call.text, /Beats Nina Iqbal .* for four\./);
  assert.equal(call.note, 'Free hit to follow.');
  const bye = engine.describeDelivery({ ...ball, kind: 'runs', runs: 2, batRuns: 0, extras: { ...extras, byes: 2 } });
  assert.match(bye.text, /2 byes\./);
  assert.equal(bye.shot, undefined);
  const runOut = engine.describeDelivery({ ...ball, kind: 'wicket', runs: 1, batRuns: 1, dismissal: 'run out', wickets: 1 },
    { fielder: 'Nina Iqbal' });
  assert.match(runOut.text, /One run completed off the bat\. Nina Iqbal makes the return\./);
  assert.equal(runOut.fielding, 'runOut');
  const stumping = engine.describeDelivery({ ...ball, legal: false, kind: 'wicket', runs: 1, batRuns: 0,
    dismissal: 'stumped', extras: { ...extras, wides: 1 }, wickets: 1 }, { fielder: 'Asha Singh' });
  assert.match(stumping.text, /Called wide\. Asha Singh takes off the bails/);
  assert.equal(stumping.shot, undefined);
});

test('Released deliveries and their replay share the same call without revealing future play', () => {
  const team = id => ({
    id, name: id,
    players: Array.from({ length: 11 }, (_, index) => ({
      id: id + index, name: id + ' Player ' + index, batting: 72 - index,
      bowling: 55 + index, keeping: index === 4 ? 80 : 20, fielding: 55, style: index < 8 ? 'Pace' : 'Finger spin',
    })),
  });
  const match = engine.createMatch({ format: 'T20', engineVersion: 'v2', seed: 12345, pitch: 'Balanced',
    home: team('Brookfield'), away: team('Kingswood'), managedTeamId: null });
  const before = structuredClone(match);
  const timeline = scheduled.timeline(match, 1_000);
  assert.deepEqual(match, before);
  assert.equal(scheduled.liveFeed(timeline, 1_000).events.length, 0);
  const first = scheduled.liveFeed(timeline, timeline.events[0].releasedAt);
  assert.equal(first.events.length, 1);
  assert(first.events[0].presentation.text);
  const rendered = matchCentre.build({ fixture: { format: 'T20' }, spectating: first }, 1);
  assert.deepEqual(rendered.events[0].presentation, first.events[0].presentation);
  const replay = scheduled.archivedFeed(scheduled.recordReplay(timeline));
  assert.deepEqual(replay.events[0].presentation, first.events[0].presentation);
  assert.deepEqual(timeline.completedMatch, engine.simulate(structuredClone(match)));
});
