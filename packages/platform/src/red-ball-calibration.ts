import type { DeliveryExtras, Identifier, MatchOptions, MatchState, ResultType, TeamInput, RedBallDeliveryCalibration } from '../../match-engine/src/engine';
import type { FirstClassDeliverySummary } from './first-class-delivery';
import { countBowlerDismissals, dismissalMixes, type BowlerDismissalCounts } from './bowler-dismissals';
import { extrasPresets } from './extras-calibration';
import { redBallObservations, type AuditCounts } from './realism-observations';

export type RedBallFormat = 'FC' | 'TEST';

export interface RedBallCalibration extends RedBallDeliveryCalibration {
  runOuts: number;
  oversPerDay: number;
  interruptions: number;
  maxOversLost: number;
  conditionsSpread: number;
  fourthInningsScoring: number;
  fourthInningsWickets: number;
  earlyInningsScoring?: number;
  closeChaseScoring?: number;
  tailScoring?: number;
  tailWickets?: number;
}

export interface RedBallSetup {
  format: RedBallFormat;
  home: TeamInput;
  away: TeamInput;
  pitch: string;
}

export interface RedBallInningsSample {
  runs: number;
  wickets: number;
  runOuts?: number;
  dismissals?: BowlerDismissalCounts;
  extras?: Partial<DeliveryExtras>;
  balls: number;
  declared: boolean;
}

export interface RedBallSample {
  outcome: ResultType;
  winner?: Identifier | null;
  innings: RedBallInningsSample[];
}

export interface RedBallBatchRequest {
  setup: RedBallSetup;
  count: number;
  seed: number;
  baseline?: RedBallCalibration;
  calibration?: RedBallCalibration;
  audit?: boolean;
}

export interface RedBallBatchResult {
  before: RedBallSample[];
  after?: RedBallSample[];
  deliveries?: FirstClassDeliverySummary;
  audit?: { before: AuditCounts; after?: AuditCounts };
}

export interface RedBallEngine {
  createMatch(options: MatchOptions): MatchState;
  playBall(match: MatchState, automatic: boolean): unknown;
}

export type RedBallBatchMessage =
  | { type: 'progress'; completed: number }
  | { type: 'done'; result: RedBallBatchResult }
  | { type: 'error'; message: string };

const redBallControls = [
  ['scoring', 'Scoring shots', .4, 2.5, .01, 'Odds of scoring off the bat.'],
  ['boundaries', 'Boundaries', .4, 2, .01, 'Boundary odds within the scoring mix.'],
  ['wickets', 'Wicket chances', .4, 2.5, .01, 'Chance creation throughout the match.'],
  ['lateScoring', 'Second-innings scoring', .5, 1.5, .01, 'Additional scoring adjustment when a side bats for the second time.'],
  ['lateWickets', 'Second-innings wickets', .5, 1.75, .01, 'Additional wicket adjustment when a side bats for the second time.'],
  ['batting', 'Batting ratings', 0, 2, .01, 'Influence of technique, shot-making and running.'],
  ['bowling', 'Bowling ratings', 0, 2, .01, 'Influence of bowling accuracy, movement and variation.'],
  ['fielding', 'Fielding and keeping', 0, 2, .01, 'Influence of catches, saves, run-outs and keeping.'],
  ['pitch', 'Pitch effects', 0, 2, .01, 'Influence of seam, spin, surface wear and outfield.'],
  ['chasePressure', 'Fourth-innings approach', 0, 2, .01, 'How strongly the chase responds to runs, wickets and time left.'],
  ['declarations', 'First-innings declaration threshold', .65, 1.3, .01, 'Lower values allow earlier declarations when a team bats for the first time.'],
  ['lateDeclarations', 'Target-setting declaration threshold', .65, 1.3, .01, 'Lower values allow a team to set the fourth-innings target earlier.'],
  ['oversPerDay', 'Base overs available per day', 55, 90, 1, 'Daily playing time before interruptions.'],
  ['interruptions', 'Time loss frequency (%)', 0, 100, 1, 'Share of matches with an additional playing-time reduction.'],
  ['maxOversLost', 'Maximum overs lost per match', 0, 220, 5, 'Upper limit of the extra reduction across the scheduled days.'],
  ['conditionsSpread', 'Scoring variation (%)', 0, 60, 1, 'Spread of match conditions around the selected pitch and ratings.'],
] as const satisfies readonly (readonly [keyof RedBallCalibration, string, number, number, number, string])[];

type RedBallControl = readonly [Exclude<keyof RedBallCalibration, 'dismissalMix' | 'extras'>, string, number, number, number, string];

const fourthInningsControls: readonly RedBallControl[] = [
  ['fourthInningsScoring', 'Fourth-innings scoring', .5, 1.5, .01, 'Scoring adjustment on top of the second-innings weight during the chase.'],
  ['fourthInningsWickets', 'Fourth-innings wickets', .5, 1.75, .01, 'Wicket adjustment on top of the second-innings weight during the chase.'],
];

const situationalControls = [
  ['earlyInningsScoring', 'Opening 20 overs scoring', .5, 1.5, .01, 'Scoring odds in the first 20 overs when each side bats for the first time.'],
  ['closeChaseScoring', 'Short fourth-innings chase scoring', .5, 1.75, .01, 'Scoring odds when chasing 200 or less with more than 60 nominal overs left at the start.'],
  ['tailScoring', 'Scoring with seven wickets down', .5, 1.75, .01, 'Scoring odds with at least seven wickets already lost.'],
  ['tailWickets', 'Wicket chances with seven wickets down', .5, 2, .01, 'Wicket odds with at least seven wickets already lost.'],
] as const satisfies readonly RedBallControl[];

const runOutControl: RedBallControl = [
  'runOuts', 'Run-out odds', 0, 2, .01, 'Multiplier on run-out odds when attempting runs. Running and throwing ratings still apply.',
];

export function controlsForRedBall(format: RedBallFormat): readonly RedBallControl[] {
  const controls = redBallControls.flatMap<RedBallControl>(control => {
    const [key, label, minimum, maximum, step, help] = control;
    if (key === 'wickets') return [[key, label, minimum, maximum, format === 'FC' ? .005 : step, help], runOutControl];
    if (format === 'TEST') return [control];
    if (key === 'oversPerDay') return [[key, label, minimum, 96, step, help]];
    if (key === 'maxOversLost') return [[key, label, minimum, maximum, 1, help]];
    return [control];
  });
  return [...controls, ...(format === 'FC' ? fourthInningsControls : []), ...situationalControls];
}

export const previousTestCalibration: RedBallCalibration = {
  scoring: .82, boundaries: .95, wickets: 1.21, lateScoring: .95, lateWickets: 1.16,
  batting: .85, bowling: .85, fielding: 1, pitch: 1, chasePressure: 1, declarations: .91, lateDeclarations: 1.17,
  oversPerDay: 88, interruptions: 48, maxOversLost: 155, conditionsSpread: 28,
  runOuts: 1,
  fourthInningsScoring: 1, fourthInningsWickets: 1,
};

export const testBeforeRunOutTuning: RedBallCalibration = { ...previousTestCalibration, interruptions: 44 };

export const testBeforeDismissalTuning: RedBallCalibration = {
  ...testBeforeRunOutTuning,
  scoring: .81, wickets: 1.33, interruptions: 49, runOuts: .25,
};

export const testBeforeExtrasTuning: RedBallCalibration = { ...testBeforeDismissalTuning, dismissalMix: dismissalMixes.TEST.all };

export const calibratedTest: RedBallCalibration = { ...testBeforeExtrasTuning, ...extrasPresets.TEST };

export const previousFirstClassCalibration: RedBallCalibration = {
  scoring: .83, boundaries: .95, wickets: .99, lateScoring: .96, lateWickets: 1.17,
  batting: .85, bowling: .85, fielding: 1, pitch: 1, chasePressure: 1.13, declarations: .85, lateDeclarations: 1.28,
  oversPerDay: 94, interruptions: 73, maxOversLost: 155, conditionsSpread: 35,
  runOuts: 1,
  fourthInningsScoring: 1, fourthInningsWickets: 1,
};

export const firstClassBeforeRunOutTuning: RedBallCalibration = {
  ...previousFirstClassCalibration,
  scoring: .85, wickets: 1.015, lateScoring: 1.06, lateWickets: 1.15, declarations: .91, lateDeclarations: 1.29,
  oversPerDay: 96, interruptions: 90, maxOversLost: 163, conditionsSpread: 38,
  fourthInningsScoring: .89, fourthInningsWickets: 1.12,
};

export const firstClassBeforeDismissalTuning: RedBallCalibration = {
  ...firstClassBeforeRunOutTuning,
  scoring: .86, wickets: 1.13, runOuts: .15,
};

export const firstClassBeforeExtrasTuning: RedBallCalibration = {
  ...firstClassBeforeDismissalTuning, dismissalMix: dismissalMixes.FC.all,
};

export const calibratedFirstClass: RedBallCalibration = { ...firstClassBeforeExtrasTuning, ...extrasPresets.FC };

export const auditedFirstClass: RedBallCalibration = {
  ...calibratedFirstClass,
  earlyInningsScoring: .77, tailScoring: 1.26, closeChaseScoring: 1.60,
};

export const auditedTest: RedBallCalibration = {
  ...calibratedTest,
  tailWickets: 1.48, tailScoring: 1.36,
  oversPerDay: 87, interruptions: 56, maxOversLost: 170,
};

export function validRedBallCalibration(format: RedBallFormat, calibration: RedBallCalibration): boolean {
  return controlsForRedBall(format).every(([key, , minimum, maximum, step]) => {
    const value = calibration[key] ?? (situationalControls.some(([setting]) => setting === key) ? 1 : NaN);
    return Number.isFinite(value) && value >= minimum && value <= maximum && (step < 1 || Number.isInteger(value));
  });
}

function draw(seed: number, salt: number): number {
  let value = (seed ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

function applyCalibration(match: MatchState, seed: number, calibration: RedBallCalibration) {
  const clock = match.clock!;
  const interrupted = draw(seed, 0xa1534765) < calibration.interruptions / 100;
  const oversLost = interrupted ? calibration.maxOversLost * draw(seed, 0x7865acbd) : 0;
  const dailyOvers = Math.max(1, calibration.oversPerDay - Math.round(oversLost / clock.days));
  clock.ballsPerDay = dailyOvers * 6;
  clock.remainingBalls = clock.days * clock.ballsPerDay;
  const conditions = draw(seed, 0x2545f491) - draw(seed, 0x73ac5697);
  match.practiceScoringOdds = 1 + conditions * calibration.conditionsSpread / 100;
  match.practiceRedBallCalibration = calibration;
}

function completeRedBallMatch(engine: RedBallEngine, setup: RedBallSetup, seed: number, calibration?: RedBallCalibration) {
  const match = engine.createMatch({ ...setup, engineVersion: 'v2', seed, managedTeamId: null, humanTeamIds: [] });
  if (calibration) applyCalibration(match, seed, calibration);
  const baseOdds = match.practiceScoringOdds ?? 1;
  const fourthScoring = setup.format === 'FC' ? calibration?.fourthInningsScoring ?? 1 : 1;
  const fourthWickets = setup.format === 'FC' ? calibration?.fourthInningsWickets ?? 1 : 1;
  const earlyScoring = calibration?.earlyInningsScoring ?? 1;
  const closeScoring = calibration?.closeChaseScoring ?? 1;
  const tailScoring = calibration?.tailScoring ?? 1;
  const tailWickets = calibration?.tailWickets ?? 1;
  const usesSituationalWeights = [fourthScoring, fourthWickets, earlyScoring, closeScoring, tailScoring, tailWickets].some(value => value !== 1);
  for (let deliveries = 0; match.status === 'live' && deliveries < 4200; deliveries++) {
    if (calibration && usesSituationalWeights) {
      const frame = match.innings[match.inningsIndex];
      const fourth = match.inningsIndex === 3;
      const clock = match.clock!;
      const nominalBallsAtStart = clock.days * 540 - clock.balls + frame.balls;
      const close = fourth && frame.target !== null && frame.target <= 200 && nominalBallsAtStart > 360;
      const opening = match.inningsIndex < 2 && frame.balls < 120;
      const tail = frame.wickets >= 7;
      const scoring = baseOdds * (fourth ? fourthScoring : 1) * (opening ? earlyScoring : 1)
        * (close ? closeScoring : 1) * (tail ? tailScoring : 1);
      const wickets = calibration.wickets * (tail ? tailWickets : 1);
      const lateWickets = calibration.lateWickets * (fourth ? fourthWickets : 1);
      match.practiceScoringOdds = scoring;
      const active = match.practiceRedBallCalibration!;
      if (active.wickets !== wickets || active.lateWickets !== lateWickets) {
        match.practiceRedBallCalibration = { ...calibration, wickets, lateWickets };
      }
    }
    if (!engine.playBall(match, true)) break;
  }
  if (match.status !== 'complete' || !match.result) throw new Error('The practice match could not finish.');
  return { match, result: match.result };
}

function summarizeMatch({ match, result }: ReturnType<typeof completeRedBallMatch>): RedBallSample {
  return {
    outcome: result.type,
    winner: result.winnerId,
    innings: match.innings.filter(innings => innings.events.length > 0).map(innings => ({
      runs: innings.runs, wickets: innings.wickets, balls: innings.balls, declared: innings.endReason === 'declared',
      runOuts: innings.events.filter(event => event.dismissal === 'run out').length,
      dismissals: countBowlerDismissals(innings.events),
      extras: { ...innings.extras },
    })),
  };
}

export function simulateRedBallMatch(engine: RedBallEngine, setup: RedBallSetup, seed: number, calibration?: RedBallCalibration): RedBallSample {
  return summarizeMatch(completeRedBallMatch(engine, setup, seed, calibration));
}

export function simulateRedBallBatch(
  engine: RedBallEngine, request: RedBallBatchRequest, progress?: (completed: number) => void,
  inspectFirstClass?: (match: Readonly<MatchState>, seed: number) => void,
): RedBallBatchResult {
  const { setup, count, seed, baseline, calibration } = request;
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000 || !Number.isSafeInteger(seed) || seed < 1 || seed > 0xffffffff) {
    throw new Error('Choose a valid seed and up to 1,000 matches per setup.');
  }
  const valid = (preset?: RedBallCalibration) => !preset || validRedBallCalibration(setup.format, preset);
  if (!valid(baseline) || !valid(calibration)) {
    throw new Error('Check the calibration ranges before running.');
  }
  for (const team of [setup.home, setup.away]) {
    if (team.players.length !== 11 || new Set(team.players.map(player => player.id)).size !== 11) {
      throw new Error('Choose eleven different players for each side.');
    }
  }
  const before: RedBallSample[] = [];
  const after: RedBallSample[] | undefined = calibration ? [] : undefined;
  const beforeAudit: AuditCounts = {};
  const afterAudit: AuditCounts = {};
  for (let index = 0; index < count; index++) {
    const matchSeed = ((seed - 1 + index) % 0xffffffff) + 1;
    const original = completeRedBallMatch(engine, setup, matchSeed, baseline);
    before.push(summarizeMatch(original));
    if (request.audit) redBallObservations(original.match, beforeAudit);
    let inspected = original;
    if (after) {
      inspected = completeRedBallMatch(engine, setup, matchSeed, calibration);
      after.push(summarizeMatch(inspected));
      if (request.audit) redBallObservations(inspected.match, afterAudit);
    }
    if (setup.format === 'FC') inspectFirstClass?.(inspected.match, matchSeed);
    if ((index + 1) % 10 === 0 || index + 1 === count) progress?.(index + 1);
  }
  return { before, after, ...(request.audit ? { audit: { before: beforeAudit, after: after ? afterAudit : undefined } } : {}) };
}
