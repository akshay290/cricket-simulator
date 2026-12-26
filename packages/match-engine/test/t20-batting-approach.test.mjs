import assert from 'node:assert/strict';
import { test } from 'node:test';
import policy from '../dist/t20-batting-approach.js';

const { situationalT20Batting: decide } = policy;
const neutral = {
  ballsFaced: 0, judgement: 60, defence: 60, technique: 60, timing: 60,
  placement: 60, power: 60, runningSpeed: 60, runningJudgement: 60,
};
const setup = {
  managerIntent: 0, ballsRemaining: 96, ballsIntoOver: 2, runs: 18, wickets: 3,
  target: null, par: 178, recentWickets: 0, partnershipBalls: 6, partnershipRuns: 4,
  bowlingEdge: 0, striker: neutral, partner: neutral,
};

test('collapses favor rotation and an established pair can accelerate', () => {
  const freshLosses = decide({ ...setup, recentWickets: 2 });
  const olderLosses = decide(setup);
  assert(freshLosses.attack < olderLosses.attack);
  assert(freshLosses.rotation > olderLosses.rotation);
  assert(freshLosses.wicketRisk < olderLosses.wicketRisk);

  const stable = { ...setup, ballsRemaining: 60, runs: 85, wickets: 0, partnershipBalls: 60, partnershipRuns: 85 };
  const established = decide({ ...stable, striker: { ...neutral, ballsFaced: 30 }, partner: { ...neutral, ballsFaced: 30 } });
  assert(established.attack > decide(stable).attack);
  assert(established.boundary > decide(stable).boundary);
});

test('fresh batters distinguish an easy finish from an urgent chase', () => {
  const finish = { ...setup, ballsRemaining: 6, runs: 160, recentWickets: 1 };
  const one = decide({ ...finish, target: 161 });
  const twelve = decide({ ...finish, target: 172 });
  assert(twelve.attack > one.attack);
  assert(twelve.boundary > one.boundary);
  assert(twelve.aerial > one.aerial);
  assert(one.rotation > twelve.rotation);
});

test('a set batter protects the tail while manager aggression still matters', () => {
  const pair = {
    ...setup, wickets: 8, ballsRemaining: 14, runs: 150, target: 173,
    striker: { ...neutral, ballsFaced: 35, judgement: 80, defence: 80, technique: 80 },
    partner: { ...neutral, judgement: 32, defence: 30, technique: 32 },
  };
  assert(decide({ ...pair, ballsIntoOver: 2 }).strikeShift < 0);
  assert(decide({ ...pair, ballsIntoOver: 5 }).strikeShift > 0);
  assert.equal(Math.abs(decide({ ...pair, ballsRemaining: 1 }).strikeShift), 0);
  assert(decide({ ...pair, managerIntent: .75 }).attack > decide({ ...pair, managerIntent: -.75 }).attack);
});

test('the recalibration separates survival, rotation and tail exposure', () => {
  const early = { ...setup, recentWickets: 2 };
  const recovered = decide(early, 2);
  assert(recovered.dot > 0);
  assert(recovered.boundary < decide(early, 1).boundary);

  const pair = { ...setup, wickets: 0, ballsRemaining: 60, runs: 85, partnershipBalls: 60, partnershipRuns: 85,
    striker: { ...neutral, ballsFaced: 30 }, partner: { ...neutral, ballsFaced: 30 } };
  assert(decide(pair, 2).single > 0);
  assert(decide(pair, 2).dot < 0);

  const late = { ...setup, target: 200, runs: 176, ballsRemaining: 8 };
  assert(decide(late, 2).single > decide({ ...late, striker: { ...neutral, ballsFaced: 20 } }, 2).single);
  assert(decide(late, 2).wicketRisk < decide(late, 1).wicketRisk);

  const exposedTail = { ...setup, wickets: 8, ballsRemaining: 18, runs: 150, recentWickets: 1 };
  assert(decide(exposedTail, 2).wicketRisk > decide(exposedTail, 1).wicketRisk);
});
