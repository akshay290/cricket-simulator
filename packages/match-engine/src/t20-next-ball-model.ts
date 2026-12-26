export interface NextBallState {
  balls: number;
  runs: number;
  wickets: number;
  inningsIndex: number;
  target: number | null;
  strikerBalls: number;
  nonStrikerBalls: number;
  partnershipBalls: number;
  partnershipRuns: number;
  ballsSinceWicket: number | null;
  recentWickets6: number;
  recentWickets12: number;
}

interface Ramp {
  readonly field: string;
  readonly start: number;
  readonly end: number;
  readonly invert?: boolean;
}

export interface T20NextBallModel {
  readonly version: 't20-learned-v1';
  readonly fingerprint: string;
  readonly outcomes: readonly string[];
  readonly features: readonly { readonly name: string; readonly ramps: readonly Ramp[] }[];
  readonly coefficients: readonly (readonly number[])[];
  readonly maxLogAdjustment: number;
}

export interface T20EraAwareModel extends Omit<T20NextBallModel, 'version'> {
  readonly version: 't20-era-aware-v1';
  readonly eraLogAdjustments: readonly number[];
}

export interface T20NextBallCalibration {
  readonly baseVersion: T20NextBallModel['version'];
  readonly baseFingerprint: string;
  readonly fingerprint: string;
  readonly residualScale: number;
  readonly runLogAdjustment: number;
  readonly wicketLogAdjustment: number;
  readonly tailWicketLogAdjustment: number;
  readonly chaseLastWicketLogAdjustment?: number;
  readonly maxLogAdjustment: number;
}

export const CLEAN_T20_OUTCOMES = ['0', '1', '2', '3', '4', '6', 'W'] as const;
const OUTCOME_RUNS = [0, 1, 2, 3, 4, 6, 0];

function boundAdjustment(score: number, maxAdjustment: number): number {
  return Math.min(maxAdjustment, Math.max(-maxAdjustment, score));
}

export function nextBallFeatures(state: NextBallState): Record<string, number> {
  const { balls, runs, wickets, inningsIndex, target, strikerBalls, nonStrikerBalls,
    recentWickets6, recentWickets12, partnershipBalls, partnershipRuns } = state;
  const runsNeeded = target === null ? 0 : target - runs;
  return {
    balls, wickets, inningsIndex, strikerBalls, nonStrikerBalls, partnershipBalls,
    recentWickets6, recentWickets12, runsNeeded,
    requiredRate: runsNeeded / Math.max(1, 120 - balls),
    scoringRate: (runs + 18) / (balls + 12),
    partnershipRate: (partnershipRuns + 9) / (partnershipBalls + 6),
    overFinalBall: Number(balls % 6 === 5),
  };
}

export function nextBallLogAdjustments(model: T20NextBallModel | T20EraAwareModel, state: NextBallState, eraWeight = 0): number[] {
  const inputs = nextBallFeatures(state);
  const activations = model.features.map(({ ramps }) => ramps.reduce((product, ramp) => {
    const value = inputs[ramp.field];
    if (!Number.isFinite(value)) throw new Error('Unknown next-ball model feature: ' + ramp.field);
    const activation = Math.min(1, Math.max(0, (value - ramp.start) / (ramp.end - ramp.start)));
    return product * (ramp.invert ? 1 - activation : activation);
  }, 1));
  return model.coefficients.map((row, outcome) => {
    const score = row.reduce((sum, coefficient, index) => sum + coefficient * activations[index], 0);
    const logAdjustment = model.version === 't20-era-aware-v1' ? score + eraWeight * model.eraLogAdjustments[outcome] : score;
    return boundAdjustment(logAdjustment, model.maxLogAdjustment);
  });
}

export function calibratedNextBallLogAdjustments(
  model: T20NextBallModel, calibration: T20NextBallCalibration, state: NextBallState
): number[] {
  const lastWicketAdjustment = state.inningsIndex === 1 && state.wickets === 9
    ? calibration.chaseLastWicketLogAdjustment ?? 0 : 0;
  const wicketAdjustment = calibration.wicketLogAdjustment
    + (state.wickets >= 7 ? calibration.tailWicketLogAdjustment : 0) + lastWicketAdjustment;
  return nextBallLogAdjustments(model, state).map((score, index) => boundAdjustment(
    calibration.residualScale * score + calibration.runLogAdjustment * OUTCOME_RUNS[index] / 6
      + (CLEAN_T20_OUTCOMES[index] === 'W' ? wicketAdjustment : 0),
    calibration.maxLogAdjustment,
  ));
}
