import assert from 'node:assert/strict';
import { test } from 'node:test';
import engine from '../dist/engine.js';

const team = id => ({
  id,
  name: id,
  wicketKeeperId: `${id}-1`,
  players: Array.from({ length: 11 }, (_, index) => ({
    id: `${id}-${index}`,
    name: `${id} fielder ${index + 1}`,
    batting: 84 - 5 * index,
    bowling: 30 + 5 * index,
    fielding: 60,
    keeping: index === 1 ? 74 : 18,
    style: index % 2 ? 'Pace' : 'Off break',
  })),
});
const lineup = { home: team('Northbridge'), away: team('Stonehill'), format: 'T20', engineVersion: 'v2' };

function withoutFieldingTrace(value) {
  return JSON.stringify(value, (key, val) => key === 'fieldingTraceVersion' || key === 'fieldingTrace' ? undefined : val);
}

test('accepted fielding details name the player without changing the delivery or match RNG', () => {
  const seen = new Set();
  for (const t20Calibration of ['t20-learned-v2.1', 't20-catboost-10-trial-v1']) {
    for (let seed = 26; seed < 44; seed++) {
      const traced = engine.createMatch({ ...lineup, seed, t20Calibration, fieldingTraceVersion: 1 });
      assert.equal(traced.fieldingTraceVersion, 1);
      const oldSavedMatch = structuredClone(traced);
      delete oldSavedMatch.fieldingTraceVersion;
      engine.simulate(oldSavedMatch);
      engine.simulate(traced);
      assert.equal(withoutFieldingTrace(traced), JSON.stringify(oldSavedMatch));
      assert.equal(traced.randomState, oldSavedMatch.randomState);
      for (const innings of traced.innings) {
        const fieldingSide = innings.bowlingTeamId === traced.home.id ? traced.home : traced.away;
        for (const event of innings.events) {
          const trace = event.fieldingTrace;
          if (!trace) continue;
          seen.add(trace.kind);
          const fielder = fieldingSide.players.find(player => player.id === trace.fielderId);
          assert(fielder);
          const presentation = engine.describeMatchDelivery(traced, innings, event);
          assert.equal(presentation.fielding, trace.kind);
          assert.equal(presentation.fielder, fielder.name);
          assert.equal(presentation.fielderId, fielder.id);
          assert(presentation.text.includes(fielder.name));
          if (trace.kind === 'drop') {
            assert.equal(event.dismissal, undefined);
            assert(event.legal && !event.freeHit);
            assert(presentation.text.includes(`Dropped by ${fielder.name}.`));
            assert.equal(presentation.controlled, false);
          }
          if (trace.kind === 'boundaryStop') {
            assert(event.batRuns >= 1 && event.batRuns <= 3);
            assert(presentation.text.includes('cuts it off before the rope'));
          }
        }
      }
    }
  }
  for (const kind of ['catch', 'drop', 'boundaryStop', 'return', 'pastFielder']) assert(seen.has(kind), kind);
});

test('Super Overs keep the fielding presentation version of their parent match', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const previous = engine.playSuperOver({ ...lineup, seed });
    const next = engine.playSuperOver({ ...lineup, seed, fieldingTraceVersion: 1 });
    assert.equal(previous.fieldingTraceVersion, undefined);
    assert.equal(next.fieldingTraceVersion, 1);
    assert(previous.innings.every(innings => innings.events.every(event => !event.fieldingTrace)));
    assert(next.innings.some(innings => innings.events.some(event => event.fieldingTrace)));
    assert.equal(withoutFieldingTrace(next), JSON.stringify(previous));
  }
});
