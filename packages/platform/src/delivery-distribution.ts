import { comparePracticeInnings, emptyPhases, simulatePracticeInnings, type DeliveryInningsEngine, type InningsPhase, type PracticeInningsOptions, type PracticeInningsResult } from './delivery-innings';
import { T20_LEAGUE_CALIBRATION_V1, type DeliveryExtras, type LimitedOversCalibration } from '../../match-engine/src/engine';
import { dismissalMixes, type BowlerDismissalCounts } from './bowler-dismissals';
import { extrasPresets } from './extras-calibration';
import { mergeAuditCounts, type AuditCounts } from './realism-observations';

export interface ScoringShape {
  low: number;
  centre: number;
  high: number;
  concentration: number;
}

export interface DistributionRequest {
  inputs: Omit<PracticeInningsOptions, 'seed' | 'scoringOdds' | 'calibration' | 'baselineScoringOdds' | 'baselineCalibration' | 'chaseTarget'>;
  count: number;
  seed: number;
  shape?: ScoringShape;
  calibration?: LimitedOversCalibration;
  baseline?: { calibration: LimitedOversCalibration; shape: ScoringShape };
  chaseTargets?: number[];
}

export interface InningsSample {
  runs: number;
  wickets: number;
  runOuts?: number;
  dismissals?: BowlerDismissalCounts;
  extras?: Partial<DeliveryExtras>;
}

export interface DistributionResult {
  before: InningsSample[];
  after?: InningsSample[];
  beforePhases: InningsPhase[];
  afterPhases?: InningsPhase[];
  chaseWins?: { before: number; after?: number };
  audit?: { before: AuditCounts; after?: AuditCounts };
}

export type DistributionMessage =
  | { type: 'progress'; completed: number }
  | { type: 'done'; result: DistributionResult }
  | { type: 'error'; message: string };

export const initialShape: ScoringShape = { low: -46, centre: -1, high: 65, concentration: 1 };

export const calibrationControls = [
  ['scoring', 'Scoring shots', .3, 2, 'Odds of scoring off the bat.'],
  ['boundaries', 'Boundaries', .3, 2, 'Odds of fours and sixes within the scoring mix.'],
  ['singles', 'Singles after the powerplay', .5, 1.5, 'Odds of scoring one off the bat in the middle and final overs.'],
  ['powerplayScoring', 'Powerplay scoring', .5, 1.5, 'Scoring-shot odds in the opening overs.'],
  ['middleScoring', 'Middle-overs scoring', .5, 1.5, 'Scoring-shot odds in the middle overs.'],
  ['deathScoring', 'Death-overs scoring', .5, 1.5, 'Scoring-shot odds at the end of the innings.'],
  ['powerplayWickets', 'Powerplay wicket chances', .25, 2.5, 'Chance creation in the opening overs.'],
  ['middleWickets', 'Middle-overs wicket chances', .25, 2.5, 'Chance creation in the middle overs.'],
  ['deathWickets', 'Death-overs wicket chances', .25, 2.5, 'Chance creation at the end of the innings.'],
  ['runOuts', 'Run-out odds', 0, 2, 'Multiplier on run-out odds when attempting runs. Running and throwing ratings still apply.'],
  ['chaseRunOuts', 'Chase run-out odds', 0, 2, 'Additional multiplier on run-out odds when batting second.'],
  ['batting', 'Batting ratings', 0, 2, 'How much technique, shot-making and running affect outcomes.'],
  ['bowling', 'Bowling ratings', 0, 2, 'How much accuracy, movement, pace, spin and deception affect outcomes.'],
  ['fielding', 'Fielding and keeping ratings', 0, 2, 'How much catches, saves, run-outs and keeping respond to ratings.'],
  ['pitch', 'Pitch and outfield', 0, 2, 'How strongly surface, dew, boundary size and outfield affect play.'],
  ['pressure', 'Chase pressure', 0, 2, 'Strength of the response to the required rate in a chase.'],
  ['chaseScoring', 'Chase scoring', .5, 1.5, 'Scoring-shot odds when batting second.'],
  ['chaseWickets', 'Chase wicket chances', .5, 1.5, 'Chance creation when batting second.'],
  ['chaseDeathScoring', 'Death-overs chase scoring', .5, 1.5, 'An additional scoring adjustment at the end of a chase.'],
  ['chaseDeathWickets', 'Death-overs chase wickets', .5, 1.5, 'An additional wicket adjustment at the end of a chase.'],
  ['recovery', 'Collapse recovery', 0, 2, 'How strongly batters protect remaining wickets after early losses.'],
] as const satisfies readonly (readonly [keyof LimitedOversCalibration, string, number, number, string])[];

export const calibratedT20: LimitedOversCalibration = {
  ...T20_LEAGUE_CALIBRATION_V1.settings,
  powerplayWickets: .85, middleWickets: .82, deathWickets: .95, chaseWickets: .94,
  runOuts: 1.36, chaseRunOuts: .77,
  dismissalMix: dismissalMixes.T20.first, chaseDismissalMix: dismissalMixes.T20.chase,
  ...extrasPresets.T20,
};

export const initialOdiShape: ScoringShape = { low: -53, centre: -6, high: 56, concentration: 1.3 };

export const calibratedOdi: LimitedOversCalibration = {
  boundaries: 1, powerplayScoring: 1, middleScoring: 1, deathScoring: 1,
  powerplayWickets: .93, middleWickets: 1.02, deathWickets: .96,
  batting: .75, bowling: .75, fielding: 1, pitch: 1, pressure: 1.1, recovery: .55, chaseWickets: .99,
  chaseDeathScoring: .88, chaseDeathWickets: .83,
  runOuts: .87, chaseRunOuts: .74,
  dismissalMix: dismissalMixes.ODI.first, chaseDismissalMix: dismissalMixes.ODI.chase,
  ...extrasPresets.ODI,
};

export const auditedT20: LimitedOversCalibration = {
  ...calibratedT20,
  powerplayScoring: 1.08, powerplayWickets: .97, chaseWickets: 1.01, chaseScoring: 1,
  singles: 1.23, boundaries: .93,
};

export const auditedOdi: LimitedOversCalibration = {
  ...calibratedOdi,
  chaseScoring: .98, chaseWickets: 1.06, chaseDeathWickets: .70,
};

export function validCalibration(calibration: LimitedOversCalibration): boolean {
  return calibrationControls.every(([key, , minimum, maximum]) => {
    const value = calibration[key] ?? (key === 'runOuts' || key === 'chaseRunOuts' || key === 'singles' ? 1 : NaN);
    return Number.isFinite(value) && value >= minimum && value <= maximum;
  });
}

export function formatDismissalShare(dismissals: number, wickets: number): string {
  return wickets ? `${(100 * dismissals / wickets).toFixed(2)}%` : '—';
}

export function validScoringShape({ low, centre, high, concentration }: ScoringShape): boolean {
  return [low, centre, high, concentration].every(Number.isFinite) &&
    low >= -80 && low <= centre && centre <= high && high <= 200 &&
    concentration >= .5 && concentration <= 5;
}

function sampleScoringOdds(seed: number, { low, centre, high, concentration }: ScoringShape): number {
  let mixed = (seed ^ 0x9e3779b9) >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  const draw = ((mixed ^ (mixed >>> 16)) >>> 0) / 0x100000000;
  const signed = 2 * draw - 1;
  const distance = Math.abs(signed) ** concentration;
  const adjustment = signed < 0 ? centre - (centre - low) * distance : centre + (high - centre) * distance;
  return 1 + adjustment / 100;
}

export function simulateDistribution(engine: DeliveryInningsEngine, request: DistributionRequest,
  progress?: (completed: number) => void): DistributionResult {
  const { inputs, count, seed, shape, calibration, baseline, chaseTargets } = request;
  if (!Number.isSafeInteger(count) || count < 1 || count > 2000 ||
      !Number.isSafeInteger(seed) || seed < 1 || seed > 0xffffffff) {
    throw new Error('Choose a valid seed and up to 2,000 innings per setup.');
  }
  if (shape && !validScoringShape(shape)) throw new Error('The low scoring adjustment must be at or below the base, and the high adjustment at or above it.');
  if (calibration && !validCalibration(calibration)) throw new Error('Enter an engine multiplier within the displayed bounds.');
  if (baseline && (!validCalibration(baseline.calibration) || !validScoringShape(baseline.shape))) {
    throw new Error('The selected baseline settings are outside the supported ranges.');
  }
  if (chaseTargets && (!chaseTargets.length || chaseTargets.some(target => !Number.isSafeInteger(target) || target < 1 || target > 1000))) {
    throw new Error('Choose a valid set of chase targets.');
  }
  const editedSetup = Boolean(calibration || shape || Object.values(inputs.ratings).some(values => values && Object.keys(values).length) ||
    inputs.matchEdits?.intent || inputs.matchEdits?.field || inputs.matchEdits?.style);
  const before: InningsSample[] = [];
  const after: InningsSample[] | undefined = editedSetup ? [] : undefined;
  const beforePhases = emptyPhases();
  const afterPhases = editedSetup ? emptyPhases() : undefined;
  let beforeWins = 0;
  let afterWins = 0;
  const beforeAudit: AuditCounts = {};
  const afterAudit: AuditCounts = {};
  function addInnings(innings: PracticeInningsResult, samples: InningsSample[], phases: InningsPhase[]) {
    samples.push({ runs: innings.runs, wickets: innings.wickets, runOuts: innings.runOuts, dismissals: innings.dismissals, extras: innings.extras });
    innings.phases.forEach((phase, index) => {
      const total = phases[index];
      total.balls += phase.balls;
      total.runs += phase.runs;
      total.wickets += phase.wickets;
      total.dots += phase.dots;
      total.fours += phase.fours;
      total.sixes += phase.sixes;
    });
  }
  for (let index = 0; index < count; index++) {
    const inningsSeed = ((seed - 1 + index) % 0xffffffff) + 1;
    const chaseTarget = chaseTargets?.[(seed - 1 + index) % chaseTargets.length];
    const options = {
      ...inputs, seed: inningsSeed, scoringOdds: shape && sampleScoringOdds(inningsSeed, shape), calibration, chaseTarget,
      baselineCalibration: baseline?.calibration, baselineScoringOdds: baseline && sampleScoringOdds(inningsSeed, baseline.shape),
    };
    if (after && afterPhases) {
      const pair = comparePracticeInnings(engine, options);
      addInnings(pair.before, before, beforePhases);
      addInnings(pair.after, after, afterPhases);
      if (inputs.audit) {
        mergeAuditCounts(beforeAudit, pair.before.audit);
        mergeAuditCounts(afterAudit, pair.after.audit);
      }
      if (chaseTarget && pair.before.runs >= chaseTarget) beforeWins++;
      if (chaseTarget && pair.after.runs >= chaseTarget) afterWins++;
    } else {
      const innings = simulatePracticeInnings(engine, options);
      addInnings(innings, before, beforePhases);
      if (inputs.audit) mergeAuditCounts(beforeAudit, innings.audit);
      if (chaseTarget && innings.runs >= chaseTarget) beforeWins++;
    }
    if ((index + 1) % 50 === 0 || index + 1 === count) progress?.(index + 1);
  }
  return { before, after, beforePhases, afterPhases,
    chaseWins: chaseTargets ? { before: beforeWins, after: editedSetup ? afterWins : undefined } : undefined,
    ...(inputs.audit ? { audit: { before: beforeAudit, after: editedSetup ? afterAudit : undefined } } : {}),
  };
}

function quantile(sorted: number[], fraction: number): number {
  const position = (sorted.length - 1) * fraction;
  const start = Math.floor(position);
  return sorted[start] + (sorted[Math.ceil(position)] - sorted[start]) * (position - start);
}

export function summarizeSamples(samples: InningsSample[], band: readonly [number, number]) {
  const scores = samples.map(({ runs }) => runs).sort((a, b) => a - b);
  const wicketCounts = Array<number>(11).fill(0);
  const totalsByBand = new Map<number, number>();
  let totalWickets = 0;
  let inside = 0;
  for (const { runs, wickets } of samples) {
    const bucket = Math.floor(runs / 10) * 10;
    totalsByBand.set(bucket, (totalsByBand.get(bucket) ?? 0) + 1);
    wicketCounts[wickets]++;
    totalWickets += wickets;
    if (runs >= band[0] && runs <= band[1]) inside++;
  }
  const { length: count } = scores;
  const commonBand = [...totalsByBand].sort(([a, aCount], [b, bCount]) => bCount - aCount || a - b)[0];
  return {
    averageRuns: scores.reduce((total, runs) => total + runs, 0) / count,
    averageWickets: totalWickets / count,
    median: quantile(scores, .5),
    centralRange: [quantile(scores, .1), quantile(scores, .9)],
    observedRange: [scores[0], scores[count - 1]],
    commonBand,
    wicketCounts,
    inBand: inside / count,
  };
}

export function scoreDistributionGap(samples: InningsSample[], target: InningsSample[]): number {
  const sorted = samples.map(sample => sample.runs).sort((a, b) => a - b);
  const reference = target.map(sample => sample.runs).sort((a, b) => a - b);
  let i = 0;
  let j = 0;
  let maximum = 0;
  while (i < sorted.length || j < reference.length) {
    const score = Math.min(sorted[i] ?? Infinity, reference[j] ?? Infinity);
    while (i < sorted.length && sorted[i] === score) i++;
    while (j < reference.length && reference[j] === score) j++;
    maximum = Math.max(maximum, Math.abs(i / sorted.length - j / reference.length));
  }
  return maximum;
}

export function wicketDistributionGap(counts: number[], target: number[]): number {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const referenceTotal = target.reduce((sum, count) => sum + count, 0);
  return .5 * counts.reduce((sum, count, index) => sum + Math.abs(count / total - target[index] / referenceTotal), 0);
}

export function scoreDensity(samples: InningsSample[], minimum: number, maximum: number) {
  const runs = samples.map(sample => sample.runs).sort((a, b) => a - b);
  const mean = runs.reduce((sum, score) => sum + score, 0) / runs.length;
  const deviation = Math.sqrt(runs.reduce((sum, score) => sum + (score - mean) ** 2, 0) / runs.length);
  const quartileSpread = (quantile(runs, .75) - quantile(runs, .25)) / 1.34;
  const spread = quartileSpread ? Math.min(deviation, quartileSpread) : deviation;
  const bandwidth = Math.max(3, Math.min(18, .9 * spread * runs.length ** -.2));
  const normalizer = 1000 / (runs.length * bandwidth * Math.sqrt(2 * Math.PI));
  return Array.from({ length: 181 }, (_, index) => {
    const score = minimum + (maximum - minimum) * index / 180;
    const frequency = runs.reduce((total, run) => total + Math.exp(-.5 * ((score - run) / bandwidth) ** 2), 0);
    return { score, percent: frequency * normalizer };
  });
}
