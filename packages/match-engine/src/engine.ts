import { situationalT20Batting, type T20SituationBatter } from './t20-batting-approach.js';
import { t20LearnedV1 } from './t20-learned-v1-model.js';
import { t20LearnedV2, t20LearnedV2Chase, t20LearnedV2Tempo } from './t20-learned-v2-calibration.js';
import { t20EraAwareV1 } from './t20-era-aware-v1-model.js';
import { calibratedNextBallLogAdjustments, nextBallLogAdjustments, type NextBallState } from './t20-next-ball-model.js';
import { catBoostTrialOutcome, catBoostTrialProbabilities, t20CatBoostTrial } from './t20-catboost-trial.js';

export type Format = 'T20' | 'ODI' | 'FC' | 'TEST';
export type Identifier = string | number;
export type BattingIntent = 'defensive' | 'cautious' | 'balanced' | 'positive' | 'aggressive' | 'attack';
export type TossDecision = 'bat' | 'bowl';
export type Session = 'Morning' | 'Afternoon' | 'Evening';
export type InningsEnd = 'all-out' | 'declared' | 'overs' | 'target' | 'time';
export type ResultType = 'runs' | 'wickets' | 'innings' | 'draw' | 'tie';
export type DeliveryKind = 'wide' | 'no-ball' | 'wicket' | 'boundary' | 'runs' | 'dot';
export type EngineVersion = 'v1' | 'v2';
export type FieldPreset = 'balanced' | 'attacking' | 'boundary';

const BATTING_ATTRIBUTES = [
  'defence', 'timing', 'judgement', 'placement', 'power', 'vsPace', 'vsFingerSpin', 'vsWristSpin',
  'runningSpeed', 'runningJudgement'
] as const;
const BOWLING_ATTRIBUTES = [
  'accuracy', 'frontFootDiscipline', 'speed', 'seam', 'swing', 'bounce', 'turn', 'drift', 'dip',
  'flight', 'deception', 'stamina'
] as const;
const FIELDING_ATTRIBUTES = ['catching', 'range', 'groundFielding', 'throwing', 'anticipation'] as const;
const KEEPING_ATTRIBUTES = ['takesPace', 'takesSpin', 'reactions', 'stumping', 'standingUp'] as const;

export interface ResolvedPlayerAttributes {
  batting: Record<typeof BATTING_ATTRIBUTES[number], number>;
  bowling: Record<typeof BOWLING_ATTRIBUTES[number], number>;
  fielding: Record<typeof FIELDING_ATTRIBUTES[number], number>;
  keeping: Record<typeof KEEPING_ATTRIBUTES[number], number>;
  consistency: number;
}

export type PlayerAttributes = { [K in keyof ResolvedPlayerAttributes]?: Partial<ResolvedPlayerAttributes[K]> };

export interface PitchProfile {
  seam: number;
  grip: number;
  carry: number;
  irregularBounce: number;
  rough: number;
  outfieldSpeed: number;
  boundaryMetres: number;
  dew: number;
  swingAvailability: number;
  wearRate: number;
}

export interface PlayerInput {
  id: Identifier;
  name: string;
  batting?: number;
  bowling?: number;
  fielding?: number;
  keeping?: number;
  form?: number;
  fatigue?: number;
  style?: string;
  attributes?: PlayerAttributes;
}

export interface TeamInput {
  id: Identifier;
  name: string;
  players: PlayerInput[];
  battingIntent?: string;
  bowlingOrder?: Identifier[];
  wicketKeeperId?: Identifier;
  fieldPreset?: FieldPreset;
}

export interface MatchOptions {
  home?: TeamInput;
  away?: TeamInput;
  format?: string;
  pitch?: string;
  pitchProfile?: Partial<PitchProfile>;
  engineVersion?: EngineVersion;
  fieldingTraceVersion?: 1;
  t20Calibration?: T20CalibrationVersion;
  t20EraWeight?: number;
  seed?: string | number;
  toss?: string;
  managedTeamId?: Identifier | null;
  tossTeamId?: Identifier | null;
  humanTeamIds?: (Identifier | null)[];
}

export interface SuperOverOptions extends MatchOptions {
  firstBattingId?: Identifier;
}

export interface Player extends PlayerInput {
  batting: number;
  bowling: number;
  fielding: number;
  keeping: number;
  form: number;
  fatigue: number;
  matchFatigue?: number;
  matchFormOffset?: number;
  attributes?: ResolvedPlayerAttributes;
}

export interface Team extends TeamInput {
  players: Player[];
  battingIntent: BattingIntent;
  bowlingOrder: Identifier[];
}

export interface BattingRow {
  id: Identifier;
  name: string;
  started: boolean;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string | null;
}

export interface BowlingRow {
  id: Identifier;
  name: string;
  balls: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
  maidens: number;
}

export interface DeliveryEvent {
  inningsIndex: number;
  number: number;
  legal: boolean;
  over: string;
  runs: number;
  batterId: Identifier;
  bowlerId: Identifier;
  batter: string;
  bowler: string;
  kind: DeliveryKind;
  text: string;
  score: number;
  wickets: number;
  balls: number;
  freeHit: boolean;
  day?: number;
  session?: Session;
  batRuns?: number;
  extras?: DeliveryExtras;
  completedRuns?: number;
  bowlerRuns?: number;
  dismissedPlayerId?: Identifier;
  dismissal?: Dismissal;
  fielderId?: Identifier;
  fieldingTrace?: DeliveryFieldingTrace;
}

type FieldingAction = 'catch' | 'drop' | 'stumping' | 'runOut' | 'boundaryStop' | 'return' | 'pastFielder';

export interface DeliveryFieldingTrace {
  kind: FieldingAction;
  fielderId: Identifier;
}

export interface DeliveryShot {
  shot?: 'defence' | 'push' | 'drive' | 'cut' | 'pull' | 'glance' | 'sweep' | 'loft' | 'leave' | 'miss';
  direction?: 'third' | 'point' | 'cover' | 'midOff' | 'straight' | 'midOn' | 'midwicket' | 'squareLeg' | 'fineLeg' | 'behind';
  timing?: 'middled' | 'wellTimed' | 'mistimed' | 'edged';
  controlled?: boolean;
}

export interface DeliveryPresentation extends DeliveryShot {
  text: string;
  note?: string;
  fielding?: FieldingAction;
  fielder?: string;
  fielderId?: Identifier;
  carryMetres?: number;
}

interface CommentaryContext {
  seed?: number | string;
  format?: Format;
  batter?: Pick<Player, 'batting' | 'attributes'>;
  bowlerStyle?: string;
  fielder?: string;
  keeperCatch?: boolean;
  boundaryMetres?: number;
  target?: number | null;
  ballsRemaining?: number;
  batterRuns?: number;
  bowlerWickets?: number;
}

export interface DeliveryExtras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface Innings {
  teamId: Identifier;
  teamName: string;
  bowlingTeamId: Identifier;
  number: number;
  target: number | null;
  runs: number;
  wickets: number;
  balls: number;
  extras: { wides: number; noBalls: number; total: number; byes?: number; legByes?: number };
  batting: BattingRow[];
  bowling: BowlingRow[];
  events: DeliveryEvent[];
  battingIntent: BattingIntent;
  striker: number;
  nonStriker: number;
  nextBatter: number;
  bowlerId: Identifier | null;
  previousBowlerId: Identifier | null;
  nextBowlerId: Identifier | null;
  overRuns: number;
  freeHit: boolean;
  newBallAt: number;
  newBalls: number;
  endReason: InningsEnd | null;
}

export interface MatchClock {
  day: number;
  days: number;
  session: Session;
  balls: number;
  ballsPerDay: number;
  remainingBalls: number;
  ballAge: number;
}

export interface FollowOn {
  teamId: Identifier;
  eligible: boolean;
  lead: number;
  minimumLead: number;
  decision: boolean | null;
}

export interface MatchResult {
  winnerId: Identifier | null;
  margin: number;
  type: ResultType;
  text: string;
}

export interface PracticeExtrasCalibration {
  odds: DeliveryExtras;
  noBallPenalty?: 1 | 2;
  wideRuns: readonly number[];
  byeRuns: readonly number[];
  legByeRuns: readonly number[];
}

export interface LimitedOversCalibration {
  extras?: PracticeExtrasCalibration;
  chaseExtras?: PracticeExtrasCalibration;
  singles?: number;
  runOuts?: number;
  chaseRunOuts?: number;
  dismissalMix?: PracticeDismissalMix;
  chaseDismissalMix?: PracticeDismissalMix;
  scoring: number;
  boundaries: number;
  powerplayScoring: number;
  middleScoring: number;
  deathScoring: number;
  powerplayWickets: number;
  middleWickets: number;
  deathWickets: number;
  batting: number;
  bowling: number;
  fielding: number;
  pitch: number;
  pressure: number;
  recovery: number;
  chaseScoring: number;
  chaseWickets: number;
  chaseDeathScoring: number;
  chaseDeathWickets: number;
  lowerOrderWickets?: number;
  chaseLowerOrderWickets?: number;
}

export const T20_LEAGUE_CALIBRATION_V1 = Object.freeze({
  version: 'ipl-2023-25-v1',
  settings: Object.freeze<LimitedOversCalibration>({
    scoring: 1, boundaries: 1, powerplayScoring: 1.20, middleScoring: 1.06, deathScoring: 1,
    powerplayWickets: .86, middleWickets: .83, deathWickets: .96,
    batting: .75, bowling: .75, fielding: 1, pitch: 1, pressure: 1.05, recovery: .75,
    chaseScoring: 1.02, chaseWickets: .91, chaseDeathScoring: 1, chaseDeathWickets: 1,
  }),
} as const);

export const T20_LEAGUE_CALIBRATION = Object.freeze({
  version: 'ipl-2023-25-v2',
  settings: Object.freeze<LimitedOversCalibration>({
    ...T20_LEAGUE_CALIBRATION_V1.settings,
    scoring: .99,
    powerplayWickets: .806, middleWickets: .778, deathWickets: .900, chaseWickets: .989,
    lowerOrderWickets: 1.259, chaseLowerOrderWickets: 1.179,
  }),
} as const);

export const T20_SITUATIONAL_RULES = Object.freeze({
  version: 't20-situational-v1',
  settings: Object.freeze<LimitedOversCalibration>({ ...T20_LEAGUE_CALIBRATION.settings, chaseScoring: 1 }),
} as const);

export const T20_SITUATIONAL_RULES_V2 = Object.freeze({
  version: 't20-situational-v2',
  settings: Object.freeze<LimitedOversCalibration>({ ...T20_SITUATIONAL_RULES.settings }),
} as const);

export const T20_LEARNED_RULES = Object.freeze({
  version: 't20-learned-v1',
  settings: Object.freeze<LimitedOversCalibration>({ ...T20_SITUATIONAL_RULES_V2.settings }),
  modelFingerprint: t20LearnedV1.fingerprint,
} as const);

export const T20_LEARNED_RULES_V2 = Object.freeze({
  version: 't20-learned-v2',
  settings: T20_LEARNED_RULES.settings,
  modelFingerprint: t20LearnedV2.fingerprint,
  baseModelFingerprint: t20LearnedV2.baseFingerprint,
} as const);

export const T20_LEARNED_RULES_V2_CHASE = Object.freeze({
  version: 't20-learned-v2.1',
  settings: T20_LEARNED_RULES_V2.settings,
  modelFingerprint: t20LearnedV2Chase.fingerprint,
  baseModelFingerprint: t20LearnedV2Chase.baseFingerprint,
} as const);

export const T20_LEARNED_RULES_V2_TEMPO = Object.freeze({
  version: 't20-learned-v2.2',
  settings: T20_LEARNED_RULES_V2_CHASE.settings,
  modelFingerprint: t20LearnedV2Tempo.fingerprint,
  baseModelFingerprint: t20LearnedV2Tempo.baseFingerprint,
} as const);

export const T20_ERA_AWARE_RULES = Object.freeze({
  version: 't20-era-aware-v1',
  settings: T20_SITUATIONAL_RULES_V2.settings,
  modelFingerprint: t20EraAwareV1.fingerprint,
} as const);

export const T20_CATBOOST_TRIAL_RULES = Object.freeze({
  version: t20CatBoostTrial.version,
  settings: T20_LEARNED_RULES_V2_CHASE.settings,
  modelFingerprint: t20CatBoostTrial.fingerprint,
} as const);

const T20_LEAGUE_CALIBRATIONS = {
  [T20_LEAGUE_CALIBRATION_V1.version]: T20_LEAGUE_CALIBRATION_V1,
  [T20_LEAGUE_CALIBRATION.version]: T20_LEAGUE_CALIBRATION,
  [T20_SITUATIONAL_RULES.version]: T20_SITUATIONAL_RULES,
  [T20_SITUATIONAL_RULES_V2.version]: T20_SITUATIONAL_RULES_V2,
  [T20_LEARNED_RULES.version]: T20_LEARNED_RULES,
  [T20_LEARNED_RULES_V2.version]: T20_LEARNED_RULES_V2,
  [T20_LEARNED_RULES_V2_CHASE.version]: T20_LEARNED_RULES_V2_CHASE,
  [T20_LEARNED_RULES_V2_TEMPO.version]: T20_LEARNED_RULES_V2_TEMPO,
  [T20_ERA_AWARE_RULES.version]: T20_ERA_AWARE_RULES,
  [T20_CATBOOST_TRIAL_RULES.version]: T20_CATBOOST_TRIAL_RULES,
};
export type T20CalibrationVersion = keyof typeof T20_LEAGUE_CALIBRATIONS;

export function supportsT20RulesVersion(value: unknown): value is T20CalibrationVersion {
  return typeof value === 'string' && Object.hasOwn(T20_LEAGUE_CALIBRATIONS, value);
}

export interface RedBallDeliveryCalibration {
  extras?: PracticeExtrasCalibration;
  scoring: number;
  boundaries: number;
  wickets: number;
  runOuts?: number;
  dismissalMix?: PracticeDismissalMix;
  lateScoring: number;
  lateWickets: number;
  batting: number;
  bowling: number;
  fielding: number;
  pitch: number;
  chasePressure: number;
  declarations: number;
  lateDeclarations: number;
}

export interface MatchState {
  practiceScoringOdds?: number;
  practiceCalibration?: LimitedOversCalibration;
  practiceRedBallCalibration?: RedBallDeliveryCalibration;
  t20Calibration?: { version: T20CalibrationVersion; settings: LimitedOversCalibration; modelFingerprint?: string; eraWeight?: number };
  home: Team;
  away: Team;
  format: Format;
  overs: number | null;
  pitch: string;
  pitchProfile?: PitchProfile;
  engineVersion?: EngineVersion;
  fieldingTraceVersion?: 1;
  seed: string | number;
  randomState: number;
  toss: { teamId: Identifier; teamName: string; decision: TossDecision } | null;
  innings: Innings[];
  inningsIndex: number;
  target: number | null;
  status: 'live' | 'complete';
  result: MatchResult | null;
  managedTeamId?: Identifier | null;
  humanTeamIds?: Identifier[];
  clock?: MatchClock;
  followOn?: FollowOn | null;
  superOver?: boolean;
}

type FormatRules = { attack: number; overs?: number; bowlerLimit?: number; days?: number; followOnLead?: number };

export const BOWLER_DISMISSALS = ['caught', 'bowled', 'lbw', 'stumped'] as const;
export type BowlerDismissal = typeof BOWLER_DISMISSALS[number];
export type PracticeDismissalMix = Partial<Record<BowlerDismissal, Partial<Record<BowlerDismissal, number>>>>;
type Dismissal = 'run out' | BowlerDismissal;

interface DetailedScore {
  extras: DeliveryExtras;
  completedRuns: number;
  fielderId?: Identifier;
  fieldingTrace?: DeliveryFieldingTrace;
}

type WicketDelivery = {
  kind: 'wicket';
  mode: Dismissal;
  fielder?: string;
  legal: boolean;
  runs: number;
  batRuns: number;
  detail?: DetailedScore;
};

type Delivery =
  | WicketDelivery
  | { kind: Exclude<DeliveryKind, 'wicket'>; legal: boolean; runs: number; batRuns: number; detail?: DetailedScore };

const FORMATS: Record<Format, FormatRules> = {
  T20: { overs: 20, bowlerLimit: 4, attack: 0.45 },
  ODI: { overs: 50, bowlerLimit: 10, attack: -0.25 },
  FC: { days: 4, followOnLead: 150, attack: -0.4 },
  TEST: { days: 5, followOnLead: 200, attack: -0.45 }
};
const BALLS_PER_SESSION = 30 * 6;
const BALLS_PER_DAY = 3 * BALLS_PER_SESSION;
const NEW_BALL_AGE = 80 * 6;
const SESSIONS: Session[] = ['Morning', 'Afternoon', 'Evening'];
const INTENTS = {
  defensive: -0.75,
  cautious: -0.35,
  balanced: 0,
  positive: 0.35,
  aggressive: 0.75,
  attack: 0.75
};
const MODULUS = 2147483647;

function limit(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function rating(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? limit(value, 0, 100) : fallback;
}

function intent(value: unknown): BattingIntent {
  const normalized = String(value).toLowerCase();
  return Object.hasOwn(INTENTS, normalized) ? normalized as BattingIntent : 'balanced';
}

function seedNumber(seed: string | number): number {
  let value = 2166136261;
  for (const character of String(seed)) {
    value = Math.imul(value ^ character.codePointAt(0)!, 16777619);
  }
  return ((value >>> 0) % (MODULUS - 1)) + 1;
}

function resolveAttributeGroup<K extends string>(
  keys: readonly K[], provided: Partial<Record<K, number>> | undefined, base: number, playerId: Identifier, group: string
): Record<K, number> {
  const result = {} as Record<K, number>;
  for (const key of keys) {
    const variation = seedNumber(`${typeof playerId}:${playerId}:${group}:${key}`) % 13 - 6;
    result[key] = Math.round(limit(rating(provided?.[key], base + variation), 1, 100));
  }
  return result;
}

export function resolvePlayerAttributes(player: PlayerInput): ResolvedPlayerAttributes {
  const given = player.attributes;
  return {
    batting: resolveAttributeGroup(BATTING_ATTRIBUTES, given?.batting, rating(player.batting, 50), player.id, 'batting'),
    bowling: resolveAttributeGroup(BOWLING_ATTRIBUTES, given?.bowling, rating(player.bowling, 35), player.id, 'bowling'),
    fielding: resolveAttributeGroup(FIELDING_ATTRIBUTES, given?.fielding, rating(player.fielding, 50), player.id, 'fielding'),
    keeping: resolveAttributeGroup(KEEPING_ATTRIBUTES, given?.keeping, rating(player.keeping, 25), player.id, 'keeping'),
    consistency: Math.round(limit(rating(given?.consistency, 48 + seedNumber(`${typeof player.id}:${player.id}:consistency`) % 17), 1, 100))
  };
}

export function resolvePitchProfile(pitch = 'Balanced', overrides: Partial<PitchProfile> = {}): PitchProfile {
  const base: PitchProfile = {
    seam: 50, grip: 50, carry: 50, irregularBounce: 50, rough: 0, outfieldSpeed: 50,
    boundaryMetres: 70, dew: 0, swingAvailability: 50, wearRate: 1
  };
  if (/green|seam/i.test(pitch)) Object.assign(base, { seam: 87, grip: 32, carry: 64, swingAvailability: 69, outfieldSpeed: 45, wearRate: 0.9 });
  else if (/dry|turn|dust|spin/i.test(pitch)) Object.assign(base, { seam: 25, grip: 86, carry: 42, irregularBounce: 67, rough: 24, swingAvailability: 38, wearRate: 1.35 });
  else if (/flat|hard|bat/i.test(pitch)) Object.assign(base, { seam: 28, grip: 32, carry: 70, irregularBounce: 26, outfieldSpeed: 69, wearRate: 0.65 });
  return {
    seam: rating(overrides.seam, base.seam),
    grip: rating(overrides.grip, base.grip),
    carry: rating(overrides.carry, base.carry),
    irregularBounce: rating(overrides.irregularBounce, base.irregularBounce),
    rough: rating(overrides.rough, base.rough),
    outfieldSpeed: rating(overrides.outfieldSpeed, base.outfieldSpeed),
    boundaryMetres: typeof overrides.boundaryMetres === 'number' && Number.isFinite(overrides.boundaryMetres)
      ? limit(overrides.boundaryMetres, 45, 95) : base.boundaryMetres,
    dew: rating(overrides.dew, base.dew),
    swingAvailability: rating(overrides.swingAvailability, base.swingAvailability),
    wearRate: typeof overrides.wearRate === 'number' && Number.isFinite(overrides.wearRate)
      ? limit(overrides.wearRate, 0, 2.5) : base.wearRate
  };
}

function random(match: MatchState): number {
  match.randomState = (match.randomState * 48271) % MODULUS;
  return match.randomState / MODULUS;
}

function normalizeTeam(team: TeamInput, weighted = false, seed: string | number = 1): Team {
  if (!team || !Array.isArray(team.players) || team.players.length !== 11) {
    throw new Error('Select eleven players for each side.');
  }
  const players: Player[] = team.players.map(({ attributes, ...player }) => ({
    ...player, ...(!weighted && attributes ? { attributes: attributes as ResolvedPlayerAttributes } : {}),
    batting: rating(player.batting, 50),
    bowling: rating(player.bowling, 35),
    fielding: rating(player.fielding, 50),
    keeping: rating(player.keeping, 25),
    form: rating(player.form, 50),
    fatigue: rating(player.fatigue, 0)
  }));
  const ids = new Set<Identifier | null | undefined>(players.map((player) => player.id));
  if (ids.has(undefined) || ids.has(null) || ids.size !== 11) {
    throw new Error('Each player in the XI needs a unique identifier.');
  }
  if (weighted) {
    for (const [index, player] of players.entries()) {
      player.attributes = resolvePlayerAttributes(team.players[index]);
      player.matchFatigue = player.fatigue / 100;
      const shock = 12 * seedNumber(`${seed}:${team.id}:${player.id}:form`) / MODULUS - 6;
      player.matchFormOffset = 4 * (player.form - 50) / 50 + (1 - player.attributes.consistency / 100) * shock;
    }
  }

  const preferred = Array.isArray(team.bowlingOrder)
    ? [...new Set(team.bowlingOrder.filter((id) => ids.has(id)))]
    : [];
  if (preferred.length < 5) {
    const ranked = [...players].sort((a, b) => b.bowling - a.bowling);
    for (const player of ranked) {
      if (!preferred.includes(player.id)) preferred.push(player.id);
      if (preferred.length === 5) break;
    }
  }
  return { ...team, players, battingIntent: intent(team.battingIntent), bowlingOrder: preferred };
}

export function formatOvers(balls: number): string {
  return Math.floor(balls / 6) + '.' + (balls % 6);
}

function inningsFor(battingTeam: Team, bowlingTeam: Team, target: number | null, number = 1, weighted = false): Innings {
  return {
    teamId: battingTeam.id,
    teamName: battingTeam.name,
    bowlingTeamId: bowlingTeam.id,
    number,
    target,
    runs: 0,
    wickets: 0,
    balls: 0,
    extras: { wides: 0, noBalls: 0, total: 0, ...(weighted ? { byes: 0, legByes: 0 } : {}) },
    batting: battingTeam.players.map((player, index) => ({
      id: player.id,
      name: player.name,
      started: index < 2,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      dismissal: null
    })),
    bowling: bowlingTeam.players.map((player) => ({
      id: player.id,
      name: player.name,
      balls: 0,
      runs: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      maidens: 0
    })),
    events: [],
    battingIntent: battingTeam.battingIntent,
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    bowlerId: null,
    previousBowlerId: null,
    nextBowlerId: null,
    overRuns: 0,
    freeHit: false,
    newBallAt: 0,
    newBalls: 1,
    endReason: null
  };
}

function isFormat(value: string): value is Format {
  return Object.hasOwn(FORMATS, value);
}

function usesWeightedEngine(version: unknown): boolean {
  if (version == null || version === 'v1') return false;
  if (version === 'v2') return true;
  throw new Error('This match uses an unsupported engine version.');
}

function validEraWeight(weight: unknown): weight is number {
  return typeof weight === 'number' && Number.isFinite(weight) && weight >= 0 && weight <= 1;
}

export function createMatch({
  home,
  away,
  format = 'T20',
  pitch = 'Balanced',
  pitchProfile,
  engineVersion,
  fieldingTraceVersion,
  t20Calibration,
  t20EraWeight,
  seed = 1,
  toss = 'auto',
  managedTeamId,
  tossTeamId = managedTeamId === undefined ? home?.id : managedTeamId,
  humanTeamIds
}: MatchOptions): MatchState {
  const normalizedFormat = String(format).toUpperCase();
  const aliases: Record<string, Format> = { OD: 'ODI', 'ONE DAY': 'ODI', 'FIRST-CLASS': 'FC', 'FIRST CLASS': 'FC' };
  const key = Object.hasOwn(aliases, normalizedFormat) ? aliases[normalizedFormat] : normalizedFormat;
  if (!isFormat(key)) throw new Error('Choose T20, ODI, first-class or Test cricket.');
  if (home?.id == null || away?.id == null || home.id === away.id) {
    throw new Error('Select two different sides.');
  }
  const rules = FORMATS[key];
  const localTeamId = managedTeamId === undefined ? tossTeamId : managedTeamId;
  const humanIds = Array.isArray(humanTeamIds) ? humanTeamIds : [localTeamId];
  const weighted = usesWeightedEngine(engineVersion);
  if (t20Calibration !== undefined && (!weighted || key !== 'T20' || !supportsT20RulesVersion(t20Calibration))) {
    throw new Error('Unsupported calibration for this match.');
  }
  if (t20EraWeight !== undefined && (t20Calibration !== T20_ERA_AWARE_RULES.version || !validEraWeight(t20EraWeight))) {
    throw new Error('Set an era weight between zero and one on an era-aware T20 match.');
  }
  const match: MatchState = {
    home: normalizeTeam(home, weighted, seed),
    away: normalizeTeam(away, weighted, seed),
    format: key,
    overs: rules.overs ?? null,
    managedTeamId: localTeamId,
    humanTeamIds: [...new Set(humanIds.filter((id): id is Identifier => id === home.id || id === away.id))],
    pitch: String(pitch),
    seed,
    randomState: seedNumber(seed),
    toss: null,
    innings: [],
    inningsIndex: 0,
    target: null,
    status: 'live',
    result: null
  };
  if (weighted) {
    match.engineVersion = 'v2';
    match.pitchProfile = resolvePitchProfile(String(pitch), pitchProfile);
    if (fieldingTraceVersion === 1) match.fieldingTraceVersion = 1;
  }
  if (t20Calibration !== undefined) {
    const profile = T20_LEAGUE_CALIBRATIONS[t20Calibration];
    match.t20Calibration = { version: t20Calibration, settings: { ...profile.settings } };
    if ('modelFingerprint' in profile) match.t20Calibration.modelFingerprint = profile.modelFingerprint;
    if (t20Calibration === T20_ERA_AWARE_RULES.version) match.t20Calibration.eraWeight = t20EraWeight ?? 0;
  }
  if (rules.days) {
    match.clock = {
      day: 1, days: rules.days, session: SESSIONS[0], balls: 0, ballsPerDay: BALLS_PER_DAY,
      remainingBalls: rules.days * BALLS_PER_DAY, ballAge: 0
    };
    match.followOn = null;
  }
  const winner = random(match) < 0.5 ? match.home : match.away;
  const loser = winner.id === match.home.id ? match.away : match.home;
  const green = weighted ? match.pitchProfile!.seam >= 70 : /green|seam/i.test(match.pitch);
  const batPreference = match.clock ? (green ? 0.44 : 0.68) : 0.5;
  const decision: TossDecision = winner.id === tossTeamId && (toss === 'bat' || toss === 'bowl')
    ? toss
    : random(match) < batPreference ? 'bat' : 'bowl';
  match.toss = { teamId: winner.id, teamName: winner.name, decision };
  const [batting, bowling] = decision === 'bat' ? [winner, loser] : [loser, winner];
  match.innings.push(inningsFor(batting, bowling, null, 1, weighted));
  return match;
}

export function currentInnings(match: MatchState): Innings {
  return match.innings[match.inningsIndex];
}

function teamFor(match: MatchState, id: Identifier): Team {
  return match.home.id === id ? match.home : match.away;
}

function pendingFollowOn(match: MatchState): boolean {
  return match.followOn?.decision === null;
}

function humanControls(match: MatchState, teamId: Identifier): boolean {
  return match.humanTeamIds?.includes(teamId) ?? match.managedTeamId === teamId;
}

function wicketLimit(match: MatchState): number {
  return match.superOver ? 2 : 10;
}

export function eligibleBowlers(match: MatchState): BowlingRow[] {
  if (match.status !== 'live' || pendingFollowOn(match)) return [];
  const innings = currentInnings(match);
  if (innings.bowlerId !== null) return [];
  const ballLimit = match.clock ? Infinity : 6 * (match.superOver ? 1 : FORMATS[match.format].bowlerLimit!);
  return innings.bowling.filter((row) => (
    row.id !== innings.previousBowlerId && row.balls < ballLimit
  ));
}

export function setBowler(match: MatchState, id: Identifier): boolean {
  if (!eligibleBowlers(match).some((row) => row.id === id)) return false;
  currentInnings(match).nextBowlerId = id;
  return true;
}

export function setBattingIntent(match: MatchState, value: unknown): boolean {
  if (match.status !== 'live' || pendingFollowOn(match)) return false;
  currentInnings(match).battingIntent = intent(value);
  return true;
}

function selectBowler(match: MatchState, innings: Innings, team: Team): Identifier {
  const eligible = eligibleBowlers(match);
  if (eligible.some((row) => row.id === innings.nextBowlerId)) return innings.nextBowlerId!;
  const order = match.clock ? team.bowlingOrder.slice(0, 5) : team.bowlingOrder;
  const over = Math.floor(innings.balls / 6);
  const first = match.clock
    ? (Math.floor(over / 8) * 2 + over % 2) % order.length
    : over % order.length;
  const preferred = [...order.slice(first), ...order.slice(0, first)];
  for (const id of preferred) {
    if (eligible.some((row) => row.id === id)) return id;
  }
  return [...eligible].sort((a, b) => {
    const playerA = team.players.find((player) => player.id === a.id);
    const playerB = team.players.find((player) => player.id === b.id);
    return playerB!.bowling - playerA!.bowling;
  })[0].id;
}

function pitchEffects(match: MatchState, innings: Innings, bowler: Player): { control: number; scoring: number } {
  const pitch = match.pitch.toLowerCase();
  const style = String(bowler.style).toLowerCase();
  const spinner = /spin|ortho|break|unorthodox|chinaman|slow/.test(style);
  const progress = match.clock
    ? match.clock.balls / (match.clock.balls + match.clock.remainingBalls)
    : innings.balls / (6 * match.overs!);
  if (match.clock) {
    const newBall = Math.max(0, 1 - match.clock.ballAge / 132);
    const green = /green|seam/.test(pitch);
    const dry = /dry|turn|dust|spin/.test(pitch);
    const flat = /flat|hard|bat/.test(pitch);
    let control = spinner ? (0.03 + 0.1 * progress) * (1 - 0.7 * newBall) : 0.11 * newBall;
    if (green) control += spinner ? 0.01 : 0.16 * (1 - 0.45 * progress) * (0.5 + 0.5 * newBall);
    if (dry && spinner) control += 0.12 + 0.14 * progress;
    if (flat) control -= 0.085 - 0.035 * progress;
    return { control, scoring: flat ? 0.055 : green || dry ? -0.035 : 0 };
  }
  if (/green|seam/.test(pitch)) return { control: spinner ? 0.02 : 0.21 * (1 - progress * 0.65), scoring: -0.06 };
  if (/dry|turn|dust|spin/.test(pitch)) return { control: spinner ? 0.12 + progress * 0.11 : 0.01, scoring: -0.03 };
  if (/flat|hard|bat/.test(pitch)) return { control: -0.06, scoring: 0.09 };
  return { control: 0, scoring: 0 };
}

function delivery(match: MatchState, innings: Innings, batter: Player, bowler: Player, fieldingTeam: Team): Delivery {
  const pitch = pitchEffects(match, innings, bowler);
  const batting = batter.batting + (batter.form - 50) * 0.19 - batter.fatigue * 0.16;
  const bowling = bowler.bowling + (bowler.form - 50) * 0.14 - bowler.fatigue * 0.15;
  const advantage = limit((batting - bowling) / 100 - pitch.control, -0.7, 0.7);
  const ballsRemaining = match.clock ? match.clock.remainingBalls : 6 * match.overs! - innings.balls;
  const phase = match.clock ? 0 : innings.balls / (6 * match.overs!);
  const requiredRate = innings.target === null
    ? 0
    : (innings.target - innings.runs) / ballsRemaining;
  const chasePressure = match.clock
    ? longChasePressure(requiredRate, innings)
    : !requiredRate ? 0 : limit(requiredRate - (match.format === 'T20' ? 1.3 : 0.9), -0.2, 0.65);
  const attack = limit(
    FORMATS[match.format].attack + INTENTS[innings.battingIntent]
      + (phase > 0.8 ? 0.32 : 0) + chasePressure
      + (match.superOver ? 0.55 : 0)
      - (innings.wickets > 6 ? 0.15 : 0),
    -1.15, 1.9
  );
  const fielding = fieldingTeam.players.reduce((sum, player) => sum + player.fielding, 0) / 11;
  const wide = match.clock
    ? limit(0.008 + (58 - bowling) * 0.00018, 0.002, 0.024)
    : limit(0.023 + (58 - bowling) * 0.00039, 0.007, 0.067);
  const noBall = limit(0.006 + (53 - bowling) * 0.00011, 0.001, 0.018);
  const draw = random(match);
  if (draw < wide) return { kind: 'wide', runs: 1, batRuns: 0, legal: false };
  if (draw < wide + noBall) return { kind: 'no-ball', runs: 1, batRuns: 0, legal: false };

  const freeHit = innings.freeHit;
  const shortFormat = match.format === 'T20';
  const wicketRate = match.clock ? 0.0125 : shortFormat ? 0.044 : 0.027;
  const attackRisk = match.clock ? 0.0058 : shortFormat ? 0.012 : 0.009;
  const abilityRisk = match.clock ? 0.033 : shortFormat ? 0.058 : 0.048;
  const fieldingRisk = match.clock ? 0.00016 : 0.00029;
  const possibleWicket = limit(
    wicketRate + attack * attackRisk - advantage * abilityRisk + (fielding - 50) * fieldingRisk,
    match.clock ? 0.004 : 0.009, 0.115
  );
  const wicket = freeHit ? possibleWicket * 0.09 : possibleWicket;
  const wicketDraw = random(match);
  if (wicketDraw < wicket) {
    const method = random(match);
    if (freeHit || method < 0.07) return { kind: 'wicket', mode: 'run out', runs: 0, batRuns: 0, legal: true };
    if (method < 0.24) return { kind: 'wicket', mode: 'bowled', runs: 0, batRuns: 0, legal: true };
    if (method < 0.38) return { kind: 'wicket', mode: 'lbw', runs: 0, batRuns: 0, legal: true };
    if (method < 0.43 && /spin|break|slow/.test(String(bowler.style).toLowerCase())) {
      const availableKeepers = fieldingTeam.players.filter((player) => player.id !== bowler.id);
      const keeper = availableKeepers.find((player) => player.id === fieldingTeam.wicketKeeperId)
        ?? availableKeepers.sort((a, b) => b.keeping - a.keeping)[0];
      return { kind: 'wicket', mode: 'stumped', fielder: keeper.name, runs: 0, batRuns: 0, legal: true };
    }
    const fielder = fieldingTeam.players[Math.floor(random(match) * fieldingTeam.players.length)];
    return { kind: 'wicket', mode: 'caught', fielder: fielder.name, runs: 0, batRuns: 0, legal: true };
  }

  const scoring = advantage + pitch.scoring;
  const probabilities = match.clock ? [
    [6, limit(0.012 + attack * 0.015 + scoring * 0.018, 0.002, 0.05)],
    [4, limit(0.060 + attack * 0.029 + scoring * 0.04, 0.016, 0.14)],
    [3, limit(0.006 + scoring * 0.004, 0.002, 0.013)],
    [2, limit(0.047 + attack * 0.014 + scoring * 0.026, 0.014, 0.085)],
    [1, limit(0.233 + attack * 0.021 + scoring * 0.047, 0.12, 0.36)]
  ] : [
    [6, limit(0.034 + attack * 0.048 + scoring * 0.042, 0.005, 0.19)],
    [4, limit(0.095 + attack * 0.044 + scoring * 0.064, 0.035, 0.23)],
    [3, limit(0.007 + scoring * 0.004, 0.003, 0.017)],
    [2, limit(0.072 + attack * 0.007 + scoring * 0.03, 0.035, 0.125)],
    [1, limit(0.35 - attack * 0.043 + scoring * 0.075, 0.22, 0.49)]
  ];
  let runDraw = random(match);
  for (const [possibleRuns, probability] of probabilities) {
    if (runDraw < probability) {
      const needed = innings.target === null ? Infinity : innings.target - innings.runs;
      const runs = possibleRuns < 4 ? Math.min(possibleRuns, needed) : possibleRuns;
      return { kind: runs >= 4 ? 'boundary' : 'runs', runs, batRuns: runs, legal: true };
    }
    runDraw -= probability;
  }
  return { kind: 'dot', runs: 0, batRuns: 0, legal: true };
}

type BowlingStyle = 'pace' | 'finger-spin' | 'wrist-spin';
type Phase = 'opening' | 'middle' | 'closing';
const CONTACT_RUNS = [0, 1, 2, 3, 4, 6] as const;
const CONTACT_BASE: Record<'T20' | 'ODI' | 'red-ball', Record<Phase, readonly number[]>> = {
  T20: {
    opening: [.39, .27, .075, .005, .16, .045, .055],
    middle: [.30, .35, .08, .01, .13, .06, .07],
    closing: [.245, .31, .10, .005, .15, .09, .10]
  },
  ODI: {
    opening: [.49, .30, .055, .005, .105, .017, .028],
    middle: [.43, .40, .060, .007, .064, .014, .025],
    closing: [.34, .32, .09, .01, .14, .05, .05]
  },
  'red-ball': {
    opening: [.61, .248, .048, .008, .058, .008, .020],
    middle: [.59, .261, .052, .008, .066, .007, .016],
    closing: [.57, .265, .060, .010, .066, .009, .020]
  }
};

const T20_CALIBRATION_CONTACT: Record<Phase, readonly number[]> = {
  opening: [.445, .210, .060, .005, .174, .051, .055],
  middle: [.291, .385, .082, .010, .117, .045, .070],
  closing: [.167, .328, .099, .005, .179, .122, .100],
};

const ODI_CALIBRATION_CONTACT: Record<Phase, readonly number[]> = {
  opening: [.682, .129, .040, .007, .100, .010, .032],
  middle: [.503, .327, .054, .005, .071, .013, .027],
  closing: [.245, .407, .094, .005, .118, .068, .063],
};

function bowlingStyle(style: string | undefined): BowlingStyle {
  const label = style ?? '';
  if (/wrist|leg[ -]?(?:spin|break)|unorthodox|chinaman|googly/i.test(label)) return 'wrist-spin';
  if (/spin|slow|orthodox|break/i.test(label)) return 'finger-spin';
  return 'pace';
}

function centered(ratingValue: number): number {
  return limit((ratingValue - 50) / 50, -1, 1);
}

function formSkill(player: Player, ratingValue: number): number {
  return centered(ratingValue + (player.matchFormOffset ?? 0));
}

function matchFatigue(player: Player): number {
  return player.matchFatigue ?? player.fatigue / 100;
}

function deliveryBallAge(match: MatchState, innings: Innings): number {
  if (match.clock) return match.clock.ballAge;
  if (match.format !== 'ODI') return innings.balls;
  const twoBallPeriod = 34 * 6;
  if (innings.balls >= twoBallPeriod) return twoBallPeriod / 2 + innings.balls - twoBallPeriod;
  return Math.floor(innings.balls / 12) * 6 + innings.balls % 6;
}

function phaseFor(match: MatchState, innings: Innings): Phase {
  if (match.superOver) return 'closing';
  if (match.clock) return match.clock.ballAge < 72 ? 'opening' : match.clock.ballAge >= 360 ? 'closing' : 'middle';
  if (match.format === 'T20') return innings.balls < 36 ? 'opening' : innings.balls >= 90 ? 'closing' : 'middle';
  return innings.balls < 60 ? 'opening' : innings.balls >= 240 ? 'closing' : 'middle';
}

function situationBatter(player: Player, ballsFaced: number, style: ReturnType<typeof bowlingStyle>): T20SituationBatter {
  const { vsPace, vsFingerSpin, vsWristSpin, ...attributes } = player.attributes!.batting;
  const technique = style === 'pace' ? vsPace : style === 'finger-spin' ? vsFingerSpin : vsWristSpin;
  return { ...attributes, ballsFaced, technique };
}

function pitchPar(pitch: PitchProfile): number {
  return limit(178 + 11 * centered(pitch.outfieldSpeed) + 9 * limit((70 - pitch.boundaryMetres) / 20, -1, 1)
    - 7 * centered(pitch.seam) - 5 * centered(pitch.grip) - 4 * centered(pitch.swingAvailability), 135, 220);
}

export interface T20ReferenceState extends NextBallState {
  recentWicketWeight: number;
  lastWicketInPowerplay?: boolean;
  strikerPosition: number;
  nonStrikerPosition: number;
}

function nextBallState(innings: Innings): T20ReferenceState {
  let lastWicket: DeliveryEvent | undefined;
  let recentWicketWeight = 0;
  let recentWickets6 = 0;
  let recentWickets12 = 0;
  for (let index = innings.events.length - 1; innings.wickets > 0 && index >= 0; index--) {
    const event = innings.events[index];
    const age = innings.balls - event.balls;
    if (event.kind === 'wicket') {
      lastWicket ??= event;
      recentWicketWeight += Math.max(0, 1 - age / 12);
      if (age < 6) recentWickets6++;
      if (age < 12) recentWickets12++;
    }
    if (lastWicket && age >= 12) break;
  }
  return {
    balls: innings.balls, runs: innings.runs, wickets: innings.wickets, target: innings.target,
    inningsIndex: innings.target === null ? 0 : 1,
    strikerBalls: innings.batting[innings.striker].balls, nonStrikerBalls: innings.batting[innings.nonStriker].balls,
    partnershipBalls: innings.balls - (lastWicket?.balls ?? 0),
    partnershipRuns: innings.runs - (lastWicket?.score ?? 0),
    ballsSinceWicket: lastWicket ? innings.balls - lastWicket.balls : null,
    recentWicketWeight, recentWickets6, recentWickets12,
    lastWicketInPowerplay: lastWicket !== undefined && lastWicket.balls - Number(lastWicket.legal) < 36,
    strikerPosition: innings.striker, nonStrikerPosition: innings.nonStriker,
  };
}

function situationApproach(
  match: MatchState, innings: Innings, batter: Player, style: ReturnType<typeof bowlingStyle>,
  edge: number, revision: 1 | 2, state: T20ReferenceState, earlyRecoveryScale?: number
) {
  const partner = teamFor(match, innings.teamId).players[innings.nonStriker];
  return situationalT20Batting({
    managerIntent: INTENTS[innings.battingIntent],
    ballsRemaining: match.overs! * 6 - innings.balls,
    ballsIntoOver: innings.balls % 6,
    runs: innings.runs,
    wickets: innings.wickets,
    target: innings.target,
    par: pitchPar(match.pitchProfile!),
    recentWickets: state.recentWicketWeight,
    earlyRecoveryScale,
    partnershipBalls: state.partnershipBalls,
    partnershipRuns: state.partnershipRuns,
    bowlingEdge: edge,
    striker: situationBatter(batter, state.strikerBalls, style),
    partner: situationBatter(partner, state.nonStrikerBalls, style),
  }, revision);
}

function weightedChoice(match: MatchState, base: readonly number[], shifts: readonly number[]): number {
  const weights = base.map((weight, index) => weight * Math.exp(shifts[index]));
  let draw = random(match) * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    draw -= weight;
    if (draw < 0) return index;
  }
  return weights.length - 1;
}

function convertChance(match: MatchState, probability: number, adjustment: number): boolean {
  const odds = probability / (1 - probability) * Math.exp(adjustment);
  return random(match) < odds / (1 + odds);
}

function chooseParticipant(match: MatchState, people: Player[]): Player {
  return people[Math.floor(random(match) * people.length)];
}

function availableKeeper(team: Team, bowler: Player, style: BowlingStyle): Player {
  const available = team.players.filter((player) => player.id !== bowler.id);
  const skill = style === 'pace' ? 'takesPace' : 'takesSpin';
  return available.find((player) => player.id === team.wicketKeeperId)
    ?? available.sort((a, b) => b.attributes!.keeping[skill] - a.attributes!.keeping[skill])[0];
}

function weightedResult(
  legal: boolean, batRuns: number, extras: DeliveryExtras, completedRuns: number, mode?: Dismissal, fielder?: Player,
  fieldingTrace?: DeliveryFieldingTrace,
): Delivery {
  const runs = batRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes;
  const detail = { extras, completedRuns, ...(fielder ? { fielderId: fielder.id } : {}),
    ...(fieldingTrace ? { fieldingTrace } : {}) };
  if (mode) return { kind: 'wicket', mode, legal, runs, batRuns, detail, ...(fielder ? { fielder: fielder.name } : {}) };
  const kind = extras.wides ? 'wide' : extras.noBalls ? 'no-ball' : batRuns >= 4 ? 'boundary' : runs ? 'runs' : 'dot';
  return { kind, legal, runs, batRuns, detail };
}

function fieldingFromOutcome(
  dismissal: Dismissal | undefined, batRuns: number, completedRuns: number, fielderKnown: boolean,
): FieldingAction | undefined {
  if (dismissal === 'caught') return 'catch';
  if (dismissal === 'stumped') return 'stumping';
  if (dismissal === 'run out') return 'runOut';
  if (!fielderKnown) return undefined;
  if (batRuns === 4) return 'pastFielder';
  if (completedRuns > 0) return 'return';
}

function acceptedFieldingTrace(outcome: Delivery, detail: DetailedScore): DeliveryFieldingTrace | undefined {
  if (detail.fieldingTrace) return detail.fieldingTrace;
  if (detail.fielderId === undefined) return undefined;
  const kind = fieldingFromOutcome(outcome.kind === 'wicket' ? outcome.mode : undefined, outcome.batRuns, detail.completedRuns, true);
  return kind ? { kind, fielderId: detail.fielderId } : undefined;
}

function dismissalDraw(state: number, salt: number): number {
  let value = (state ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

function confirmedBowlerWicket(
  match: MatchState, extras: DeliveryExtras, original: BowlerDismissal, originalFielder: Player | undefined,
  mix: PracticeDismissalMix | undefined, spin: boolean, keeper: Player, outfielders: Player[],
): Delivery {
  const alternatives = mix?.[original];
  if (!alternatives) return weightedResult(true, 0, extras, 0, original, originalFielder);
  // Choosing the method for a confirmed wicket must not advance the match's delivery RNG.
  let draw = dismissalDraw(match.randomState, 0x4d6a7a45);
  for (const method of BOWLER_DISMISSALS) {
    if (method === original || (method === 'stumped' && !spin)) continue;
    draw -= alternatives[method] ?? 0;
    if (draw >= 0) continue;
    let fielder: Player | undefined;
    if (method === 'stumped') fielder = keeper;
    if (method === 'caught') {
      const location = dismissalDraw(match.randomState, 0xc204157f);
      fielder = original === 'stumped' || location < .25 ? keeper
        : outfielders[Math.floor((location - .25) / .75 * outfielders.length)] ?? keeper;
    }
    return weightedResult(true, 0, extras, 0, method, fielder);
  }
  return weightedResult(true, 0, extras, 0, original, originalFielder);
}

function extraRunAmount(match: MatchState, weights: readonly number[]): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = random(match) * total;
  for (let index = 0; index < weights.length; index++) {
    draw -= weights[index];
    if (draw < 0) return index + 1;
  }
  return 1;
}

interface T20OddsProbe {
  state: T20ReferenceState;
  samplesPerContact: number;
  probabilities: number[];
}

function cleanT20Outcome(delivery: Delivery): number {
  if (!delivery.legal || delivery.runs !== delivery.batRuns) return -1;
  if (delivery.kind === 'wicket') return delivery.mode === 'run out' || delivery.runs !== 0 ? -1 : 6;
  return (CONTACT_RUNS as readonly number[]).indexOf(delivery.batRuns);
}

function weightedDelivery(
  match: MatchState, innings: Innings, batter: Player, bowler: Player, fieldingTeam: Team, probe?: T20OddsProbe
): Delivery {
  const pitch = match.pitchProfile!;
  const style = bowlingStyle(bowler.style);
  const phase = phaseFor(match, innings);
  const t20Rules = match.t20Calibration?.version;
  const tempo = t20Rules === T20_LEARNED_RULES_V2_TEMPO.version && !match.superOver;
  const { deathTransitionStart, deathTransitionEnd } = t20LearnedV2Tempo;
  const transition = limit((innings.balls - deathTransitionStart) / (deathTransitionEnd - deathTransitionStart), 0, 1);
  const death = tempo ? transition * transition * (3 - 2 * transition) : Number(phase === 'closing');
  const blend = (middle: number, closing: number) => middle + death * (closing - middle);
  const calibration = !match.clock && !match.superOver
    ? match.t20Calibration?.settings ?? match.practiceCalibration : undefined;
  const redBall = match.clock ? match.practiceRedBallCalibration : undefined;
  const ratings = calibration ?? redBall;
  const base = tempo && phase !== 'opening'
    ? T20_CALIBRATION_CONTACT.middle.map((middle, index) => blend(middle, T20_CALIBRATION_CONTACT.closing[index]))
    : calibration ? (match.format === 'ODI' ? ODI_CALIBRATION_CONTACT : T20_CALIBRATION_CONTACT)[phase]
      : CONTACT_BASE[match.clock ? 'red-ball' : match.format === 'T20' ? 'T20' : 'ODI'][phase];
  const bats = batter.attributes!.batting;
  const bowls = bowler.attributes!.bowling;
  const batSkill = (value: number) => formSkill(batter, value) * (ratings?.batting ?? 1);
  const bowlSkill = (value: number) => formSkill(bowler, value) * (ratings?.bowling ?? 1);
  const fieldSkill = (player: Player, value: number) => formSkill(player, value) * (ratings?.fielding ?? 1);
  const technique = style === 'pace' ? bats.vsPace : style === 'finger-spin' ? bats.vsFingerSpin : bats.vsWristSpin;
  const spin = style !== 'pace';
  const weapon = spin
    ? .40 * bowlSkill(bowls.turn) + .25 * bowlSkill(bowls.drift) + .20 * bowlSkill(bowls.dip) + .15 * bowlSkill(bowls.flight)
    : .35 * bowlSkill(bowls.speed) + .30 * bowlSkill(bowls.seam) + .20 * bowlSkill(bowls.swing) + .15 * bowlSkill(bowls.bounce);
  const accuracy = bowlSkill(bowls.accuracy);
  const fatigue = matchFatigue(bowler);
  const delivered = probe ? innings.balls + probe.state.inningsIndex * 120
    : match.clock?.balls ?? match.innings.reduce((total, frame) => total + frame.balls, 0);
  const wear = limit(delivered / 2160 * pitch.wearRate, 0, 1);
  const newness = limit(1 - deliveryBallAge(match, innings) / 150, 0, 1);
  const pitchWeight = ratings?.pitch ?? 1;
  const dew = limit(pitch.dew / 100 * pitchWeight, 0, 1);
  const rough = limit(pitch.rough / 100 + .45 * wear, 0, 1);
  const seam = limit(.70 * centered(pitch.seam) + .25 * newness - .30 * wear, -1, 1);
  const turn = limit(.75 * centered(pitch.grip) + .40 * wear, -1, 1);
  const bounce = centered(pitch.irregularBounce);
  const movement = limit(spin
    ? .55 * turn + .25 * rough + .20 * bounce - .35 * dew
    : .50 * seam + .20 * bounce + .30 * centered(pitch.swingAvailability) + .12 * centered(pitch.carry) * bowlSkill(bowls.bounce),
  -1, 1) * pitchWeight;
  const protection = .45 * batSkill(technique) + .35 * batSkill(bats.defence) + .20 * batSkill(bats.judgement);
  const execution = .45 * accuracy + .35 * weapon + .20 * bowlSkill(bowls.deception);
  const edge = limit(execution - protection + .30 * movement * (.65 + .35 * weapon) + .15 * matchFatigue(batter) - .20 * fatigue, -1.25, 1.25);
  const shot = .45 * batSkill(bats.placement) + .35 * batSkill(bats.power) + .20 * batSkill(bats.timing);
  const running = .55 * batSkill(bats.runningSpeed) + .45 * batSkill(bats.runningJudgement);
  const coverage = fieldingTeam.fieldPreset === 'attacking' ? -.6 : fieldingTeam.fieldPreset === 'boundary' ? .65 : 0;
  const outfield = centered(pitch.outfieldSpeed) * pitchWeight;
  const ground = .35 * outfield + .35 * limit((70 - pitch.boundaryMetres) / 20, -1, 1) * pitchWeight - .30 * coverage;
  const targetLeft = innings.target === null ? Infinity : innings.target - innings.runs;
  const phaseRate = base.slice(0, 6).reduce((sum, weight, index) => sum + weight * CONTACT_RUNS[index], 0);
  const urgency = !match.clock && innings.battingIntent === 'balanced' && Number.isFinite(targetLeft)
    ? limit((targetLeft / Math.max(1, match.overs! * 6 - innings.balls) - phaseRate) / Math.max(1, phaseRate), -1, 1)
    : 0;
  const ballsFaced = innings.batting[innings.striker].balls;
  const odi = match.format === 'ODI';
  const progress = innings.balls / (odi ? 300 : 120);
  const expectedProgressWickets = (odi ? 6.6 : 6) * progress ** (odi ? 1.1 : 1.18);
  const recovery = calibration ? calibration.recovery * limit((innings.wickets - .5 - expectedProgressWickets) / 3, -1, 1) : 0;
  const rebuild = innings.battingIntent === 'balanced' ? Math.max(0, recovery) * .24 * (1 - Math.max(0, urgency)) : 0;
  const composure = limit(1 - .45 * batSkill(bats.judgement), .5, 1.5);
  const chaseRisk = calibration ? .22 * Math.max(0, urgency) * calibration.pressure * composure : 0;
  const settled = calibration ? .16 * limit((ballsFaced - (odi ? 5 : 3)) / (odi ? 30 : 18), 0, 1) : 0;
  let redBallApproach = 0;
  if (redBall && match.clock && innings.target !== null) {
    const required = targetLeft / Math.max(1, match.clock.remainingBalls);
    const defend = required > .72 || (innings.wickets >= 7 && required > .48);
    redBallApproach = (defend ? -.38 : limit(required - .34, 0, .28)) * redBall.chasePressure;
  }
  const standardAttack = limit(INTENTS[innings.battingIntent] + .35 * urgency * (calibration?.pressure ?? 1)
    - rebuild + redBallApproach + (match.superOver ? .3 : 0), -1, 1);
  const learnedCalibration = tempo ? t20LearnedV2Tempo
    : t20Rules === T20_LEARNED_RULES_V2_CHASE.version ? t20LearnedV2Chase
    : t20Rules === T20_LEARNED_RULES_V2.version ? t20LearnedV2 : null;
  const eraAware = t20Rules === T20_ERA_AWARE_RULES.version;
  const catBoostTrial = !match.superOver && t20Rules === T20_CATBOOST_TRIAL_RULES.version;
  const learned = !match.superOver && (eraAware || learnedCalibration !== null || t20Rules === T20_LEARNED_RULES.version);
  const situational = learned || catBoostTrial || t20Rules === T20_SITUATIONAL_RULES.version || t20Rules === T20_SITUATIONAL_RULES_V2.version;
  const situation = situational && !match.superOver ? probe?.state ?? nextBallState(innings) : null;
  const singlePowerplayLoss = tempo && situation && situation.wickets === 1 && situation.ballsSinceWicket !== null &&
    (situation.lastWicketInPowerplay ?? situation.balls - situation.ballsSinceWicket <= 36);
  const approach = situation
    ? situationApproach(match, innings, batter, style, edge, t20Rules === T20_SITUATIONAL_RULES.version ? 1 : 2, situation,
      singlePowerplayLoss ? t20LearnedV2Tempo.singlePowerplayRecoveryScale : undefined)
    : null;
  const attack = approach ? limit(approach.attack + (innings.freeHit ? .18 : 0), -1, 1) : standardAttack;
  const keeper = availableKeeper(fieldingTeam, bowler, style);
  const keeperSkill = (value: number) => fieldSkill(keeper, value);
  const takes = keeperSkill(spin ? keeper.attributes!.keeping.takesSpin : keeper.attributes!.keeping.takesPace);
  const reactions = keeperSkill(keeper.attributes!.keeping.reactions);
  const extra: DeliveryExtras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const chasing = innings.target !== null;
  const practice = match.superOver ? undefined : match.practiceCalibration;
  const extrasProfile = redBall?.extras ?? (chasing ? practice?.chaseExtras ?? practice?.extras : practice?.extras);
  const extraOdds = extrasProfile?.odds;
  const legalityBase = match.clock ? [.990, .006, .004] : match.format === 'T20'
    ? tempo ? [blend(.976, .969), blend(.020, .026), blend(.004, .005)]
      : phase === 'closing' ? [.969, .026, .005] : [.976, .020, .004]
    : [.979, .017, .004];
  const legality = probe ? 0 : weightedChoice(match, legalityBase, [
    0,
    -.80 * accuracy + .40 * fatigue + .35 * (tempo ? blend(.25, .7) : phase === 'closing' ? .7 : .25) + .25 * dew + Math.log(extraOdds?.wides ?? 1),
    -.35 * bowlSkill(bowls.frontFootDiscipline) + .45 * fatigue + .25 * (tempo ? blend(.2, .6) : phase === 'closing' ? .6 : .2) + Math.log(extraOdds?.noBalls ?? 1)
  ]);
  const legal = legality === 0;
  if (legality === 1) {
    extra.wides = 1;
    if (targetLeft === 1) return weightedResult(false, 0, extra, 0);
    if (spin && !innings.freeHit && attack > .15 && convertChance(match, .018,
      .85 * keeperSkill(keeper.attributes!.keeping.stumping) + .45 * keeperSkill(keeper.attributes!.keeping.standingUp))) {
      return weightedResult(false, 0, extra, 0, 'stumped', keeper);
    }
    if (extrasProfile) {
      const amount = extraRunAmount(match, extrasProfile.wideRuns);
      const completed = amount >= 5 ? 0 : Math.min(amount - 1, targetLeft - 1);
      extra.wides = amount >= 5 ? amount : 1 + completed;
      return weightedResult(false, 0, extra, completed);
    }
    const run = convertChance(match, .12, -.85 * takes - .35 * reactions + .65 * dew) ? 1 : 0;
    extra.wides += run;
    return weightedResult(false, 0, extra, run);
  }
  if (legality === 2) {
    extra.noBalls = extrasProfile?.noBallPenalty ?? 1;
    if (targetLeft <= extra.noBalls) return weightedResult(false, 0, extra, 0);
  }
  const phaseScoring = phase === 'opening' ? calibration?.powerplayScoring
    : tempo && calibration ? blend(calibration.middleScoring, calibration.deathScoring)
      : phase === 'middle' ? calibration?.middleScoring : calibration?.deathScoring;
  const closingChase = chasing && phase === 'closing';
  const lateRedBall = redBall && match.inningsIndex >= 2;
  const scoringBias = Math.log(limit(match.practiceScoringOdds ?? 1, .2, 3))
    + Math.log((ratings?.scoring ?? 1) * (phaseScoring ?? 1) * (chasing ? calibration?.chaseScoring ?? 1 : 1)
      * (closingChase ? calibration?.chaseDeathScoring ?? 1 : 1) * (lateRedBall ? redBall.lateScoring : 1));
  const boundaryBias = Math.log(ratings?.boundaries ?? 1);
  const singlesBias = phase === 'opening' ? 0 : Math.log(practice?.singles ?? 1);
  const phaseWickets = phase === 'opening' ? calibration?.powerplayWickets
    : tempo && calibration ? blend(calibration.middleWickets, calibration.deathWickets)
      : phase === 'middle' ? calibration?.middleWickets : calibration?.deathWickets;
  let lowerOrderWicketBias = 0;
  if (match.format === 'T20' && calibration?.lowerOrderWickets !== undefined) {
    // The effect builds as partners are lost. A capable set batter still protects the tail.
    const exposure = limit((innings.wickets - 4) / 3, 0, 1);
    const lowerOrderOdds = calibration.lowerOrderWickets * (chasing ? calibration.chaseLowerOrderWickets ?? 1 : 1);
    lowerOrderWicketBias = Math.log(lowerOrderOdds) * exposure * limit(1 - .5 * protection, .75, 1.25);
  }
  const wicketBias = Math.log((phaseWickets ?? 1) * (chasing ? calibration?.chaseWickets ?? 1 : 1)
    * (closingChase ? calibration?.chaseDeathWickets ?? 1 : 1) * (redBall?.wickets ?? 1) * (lateRedBall ? redBall.lateWickets : 1));
  const contactShifts = [
    .55 * edge - .35 * attack - .25 * shot,
    -.05 * edge - .15 * attack + .25 * running + .15 * coverage + scoringBias + singlesBias,
    -.10 * edge + .15 * attack + .30 * running - .10 * coverage + scoringBias,
    -.10 * edge + .10 * attack + .50 * running - .10 * coverage + scoringBias,
    -.55 * edge + .55 * attack + .45 * shot + .55 * ground + scoringBias + boundaryBias,
    -.75 * edge + .85 * attack + .65 * shot + .40 * ground + scoringBias + boundaryBias,
    1.15 * edge + .60 * attack + wicketBias + chaseRisk - settled - recovery * .85 + lowerOrderWicketBias
  ];
  if (approach) {
    const { rotation, boundary, aerial, wicketRisk } = approach;
    const oddRuns = legal ? approach.strikeShift : 0;
    const shifts = [
      -.25 * rotation + (approach.dot ?? 0), rotation + oddRuns + (approach.single ?? 0),
      .65 * rotation, .5 * oddRuns, boundary, boundary + aerial, wicketRisk,
    ];
    for (const [index, shift] of shifts.entries()) contactShifts[index] += shift;
  }
  const noDismissal = !legal || innings.freeHit;
  const recordFielding = match.fieldingTraceVersion === 1 && !probe;
  const outfielders = fieldingTeam.players.filter((player) => player.id !== keeper.id && player.id !== bowler.id);
  const resolveContact = (contact: number, extra: DeliveryExtras): Delivery => {
    let runs: number = contact < CONTACT_RUNS.length ? CONTACT_RUNS[contact] : 0;
    let batRuns: number = runs;
    let fieldingTrace: DeliveryFieldingTrace | undefined;
    if (contact === CONTACT_RUNS.length) {
      const chance = weightedChoice(match, spin ? [.30, .46, .18, .06] : [.36, .48, .16, 0], [0, 0, 0, 0]);
      if (!noDismissal) {
        const practice = match.practiceCalibration;
        const dismissalMix = redBall?.dismissalMix ??
          (chasing ? practice?.chaseDismissalMix ?? practice?.dismissalMix : practice?.dismissalMix);
        const confirm = (method: BowlerDismissal, fielder?: Player) =>
          confirmedBowlerWicket(match, extra, method, fielder, dismissalMix, spin, keeper, outfielders);
        if (chance === 0) return confirm(random(match) < .56 ? 'bowled' : 'lbw');
        const difficulty = .25 + .4 * random(match) + .25 * dew;
        if (chance === 1) {
          const fielder = chooseParticipant(match, outfielders);
          if (convertChance(match, .62, fieldSkill(fielder, fielder.attributes!.fielding.catching) - .45 * coverage - .85 * difficulty)) {
            return confirm('caught', fielder);
          }
          if (recordFielding) fieldingTrace = { kind: 'drop', fielderId: fielder.id };
        } else if (chance === 2) {
          if (convertChance(match, .72, .85 * takes + .35 * reactions - .90 * difficulty)) {
            return confirm('caught', keeper);
          }
          if (recordFielding) fieldingTrace = { kind: 'drop', fielderId: keeper.id };
        } else if (attack > -.4 && convertChance(match, .68,
          .85 * keeperSkill(keeper.attributes!.keeping.stumping) + .45 * keeperSkill(keeper.attributes!.keeping.standingUp)
            + .25 * reactions - .70 * difficulty)) {
          return confirm('stumped', keeper);
        }
      }
      runs = weightedChoice(match, [.60, .30, .10], [0, 0, 0]) as 0 | 1 | 2;
      batRuns = runs;
    }
    let groundFielder: Player | undefined;
    if (runs === 4) {
      groundFielder = chooseParticipant(match, outfielders);
      const skill = groundFielder.attributes!.fielding;
      if (convertChance(match, .20, .65 * fieldSkill(groundFielder, skill.range) + .40 * fieldSkill(groundFielder, skill.groundFielding)
        + .40 * fieldSkill(groundFielder, skill.anticipation) + .45 * coverage - .55 * outfield)) {
        runs = random(match) < .80 ? 2 : 3;
        batRuns = runs;
        if (recordFielding) fieldingTrace = { kind: 'boundaryStop', fielderId: groundFielder.id };
      }
    }
    if (runs < 4) {
      runs = Math.min(runs, targetLeft - extra.noBalls) as 0 | 1 | 2 | 3;
      batRuns = runs;
    }
    if (runs > 0 && runs < 4) {
      groundFielder ??= chooseParticipant(match, outfielders);
      const skill = groundFielder.attributes!.fielding;
      const practice = match.practiceCalibration;
      const runOutOdds = redBall?.runOuts ?? (practice?.runOuts ?? 1) * (chasing ? practice?.chaseRunOuts ?? 1 : 1);
      if (convertChance(match, .005, .65 * fieldSkill(groundFielder, skill.throwing) + .35 * fieldSkill(groundFielder, skill.groundFielding)
        - .55 * batSkill(bats.runningJudgement) - .35 * batSkill(bats.runningSpeed) + .30 * (runs - 1) / 2
        + Math.log(runOutOdds))) {
        return weightedResult(legal, 0, extra, 0, 'run out', groundFielder);
      }
    }
    if (runs === 0 && contact === 0) {
      if (convertChance(match, .004, -.85 * takes - .35 * reactions + .65 * Math.abs(movement) + Math.log(extraOdds?.byes ?? 1))) {
        const amount = extrasProfile ? extraRunAmount(match, extrasProfile.byeRuns) : 1;
        extra.byes = amount >= 4 ? amount : Math.min(amount, targetLeft - extra.noBalls);
        runs = extra.byes;
      } else if (attack > -.65 && convertChance(match, .005, .35 * Math.abs(movement) + Math.log(extraOdds?.legByes ?? 1))) {
        const amount = extrasProfile ? extraRunAmount(match, extrasProfile.legByeRuns) : 1;
        extra.legByes = amount >= 4 ? amount : Math.min(amount, targetLeft - extra.noBalls);
        runs = extra.legByes;
      }
    }
    return weightedResult(legal, batRuns, extra, runs < 4 ? runs : 0, undefined, groundFielder, fieldingTrace);
  };

  const learnedSituation = singlePowerplayLoss && situation ? {
    ...situation, recentWickets6: 1 - limit(((situation.ballsSinceWicket ?? 0) - 4) / 4, 0, 1),
  } : situation;
  const logAdjustments = learned && learnedSituation ? (learnedCalibration
    ? calibratedNextBallLogAdjustments(t20LearnedV1, learnedCalibration, learnedSituation)
    : nextBallLogAdjustments(eraAware ? t20EraAwareV1 : t20LearnedV1, learnedSituation, match.t20Calibration?.eraWeight)) : null;
  if (tempo && logAdjustments) {
    const setAtDeath = death * limit((ballsFaced - 8) / 12, 0, 1);
    logAdjustments[4] -= setAtDeath * t20LearnedV2Tempo.setFourDiscount;
    logAdjustments[5] -= setAtDeath * t20LearnedV2Tempo.setSixDiscount;
  }
  if (probe) {
    const probabilityMass = probe.probabilities;
    const weights = logAdjustments?.map(value => Math.exp(value));
    for (const [contact, weight] of base.entries()) {
      const mass = weight * Math.exp(contactShifts[contact]) / probe.samplesPerContact;
      for (let attempt = 0; attempt < probe.samplesPerContact; attempt++) {
        const outcome = cleanT20Outcome(resolveContact(contact, { ...extra }));
        if (outcome >= 0) probabilityMass[outcome] += mass * (weights?.[outcome] ?? 1);
      }
    }
    return weightedResult(true, 0, extra, 0);
  }

  const first = resolveContact(weightedChoice(match, base, contactShifts), extra);
  if (catBoostTrial && situation && legal && !innings.freeHit) {
    const firstClass = cleanT20Outcome(first);
    if (firstClass < 0) return first;
    const selected = catBoostTrialOutcome(situation, () => random(match));
    if (selected < 0 || selected === firstClass) return first;
    for (let attempt = 0; attempt < t20CatBoostTrial.maxResolverDraws; attempt++) {
      const candidate = resolveContact(weightedChoice(match, base, contactShifts),
        { wides: 0, noBalls: 0, byes: 0, legByes: 0 });
      if (cleanT20Outcome(candidate) === selected) return candidate;
    }
    return first;
  }
  if (!logAdjustments || !legal || innings.freeHit || cleanT20Outcome(first) < 0) return first;
  const highestAdjustment = Math.max(...logAdjustments);
  let candidate = first;
  // Keep exceptional deliveries at their original rate. Reweight only ordinary legal outcomes.
  for (let attempt = 0; attempt < 64; attempt++) {
    const index = cleanT20Outcome(candidate);
    if (index >= 0 && random(match) < Math.exp(logAdjustments[index] - highestAdjustment)) return candidate;
    if (attempt < 63) candidate = resolveContact(weightedChoice(match, base, contactShifts),
      { wides: 0, noBalls: 0, byes: 0, legByes: 0 });
  }
  return first;
}

/** A repeatable forecast for ordinary legal outcomes, with the selected profile's weights. */
export function previewT20CleanOdds(
  match: MatchState, state: T20ReferenceState, bowlerId: Identifier, samplesPerContact = 32
): number[] {
  const rules = match.t20Calibration?.version;
  if (match.format !== 'T20' || (rules !== T20_SITUATIONAL_RULES_V2.version &&
      rules !== T20_LEARNED_RULES_V2_CHASE.version && rules !== T20_LEARNED_RULES_V2_TEMPO.version &&
      rules !== T20_CATBOOST_TRIAL_RULES.version) ||
      !Number.isInteger(samplesPerContact) || samplesPerContact < 1 || samplesPerContact > 256) {
    throw new Error('Choose a supported T20 forecast profile and sample count.');
  }
  const template = currentInnings(match);
  const battingTeam = teamFor(match, template.teamId);
  const fielding = teamFor(match, template.bowlingTeamId);
  const batter = battingTeam.players[state.strikerPosition];
  const partner = battingTeam.players[state.nonStrikerPosition];
  const bowler = fielding.players.find(player => player.id === bowlerId);
  if (!batter || !partner || batter === partner || !bowler) throw new Error('Invalid reference batting pair or bowler.');
  const batting = template.batting.slice();
  batting[state.strikerPosition] = { ...batting[state.strikerPosition], balls: state.strikerBalls };
  batting[state.nonStrikerPosition] = { ...batting[state.nonStrikerPosition], balls: state.nonStrikerBalls };
  const innings: Innings = { ...template, balls: state.balls, runs: state.runs, wickets: state.wickets, target: state.target,
    striker: state.strikerPosition, nonStriker: state.nonStrikerPosition, batting, freeHit: false };
  const probabilities = Array<number>(7).fill(0);
  const savedRandomState = match.randomState;
  try {
    weightedDelivery(match, innings, batter, bowler, fielding, { state, samplesPerContact, probabilities });
  } finally {
    match.randomState = savedRandomState;
  }
  const mass = probabilities.reduce((sum, value) => sum + value, 0);
  if (mass <= 0) throw new Error('No ordinary T20 outcome found in the reference state.');
  const prior = [.30, .29, .10, .008, .183, .064, .055];
  const smoothing = 1 / (7 * samplesPerContact);
  const weightedOdds = probabilities.map((value, index) => (value / mass + smoothing * prior[index]) / (1 + smoothing));
  if (rules !== T20_CATBOOST_TRIAL_RULES.version) return weightedOdds;
  const learnedOdds = catBoostTrialProbabilities(state);
  return weightedOdds.map((value, index) => value * (1 - t20CatBoostTrial.learnedShare) + learnedOdds[index] * t20CatBoostTrial.learnedShare);
}

function longChasePressure(requiredRate: number, innings: Innings): number {
  if (!requiredRate || innings.battingIntent !== 'balanced') return 0;
  if (requiredRate > 0.83 || (innings.wickets >= 7 && requiredRate > 0.5)) return -0.5;
  return limit(requiredRate - 0.4, 0, 0.3);
}

function wicketText(outcome: WicketDelivery, bowler: Player): string {
  switch (outcome.mode) {
    case 'run out': return 'run out';
    case 'bowled': return 'b ' + bowler.name;
    case 'lbw': return 'lbw b ' + bowler.name;
    case 'stumped': return 'st ' + outcome.fielder + ' b ' + bowler.name;
    default: return 'c ' + outcome.fielder + ' b ' + bowler.name;
  }
}

function commentary(outcome: Delivery, batter: Player, bowler: Player, multiDay: boolean): string {
  const start = bowler.name + ' to ' + batter.name + '. ';
  if (outcome.detail) {
    const { wides, noBalls, byes, legByes } = outcome.detail.extras;
    if (outcome.kind === 'wicket' && (wides || noBalls)) {
      return start + (wides ? 'Wide.' : 'No-ball.') + ' Wicket! ' + wicketText(outcome, bowler) + '.';
    }
    if (wides) return start + (wides === 1 ? 'Wide ball.' : `${wides} wides.`);
    if (noBalls || byes || legByes) {
      const parts = [];
      if (noBalls) parts.push(noBalls === 1 ? 'No-ball.' : 'No-ball. ' + noBalls + ' penalty runs.');
      if (outcome.batRuns) parts.push(`${outcome.batRuns} off the bat.`);
      if (byes) parts.push(byes === 1 ? 'A bye.' : `${byes} byes.`);
      if (legByes) parts.push(legByes === 1 ? 'A leg bye.' : `${legByes} leg byes.`);
      if (noBalls && !multiDay) parts.push('Free hit to follow.');
      return start + parts.join(' ');
    }
  }
  switch (outcome.kind) {
    case 'wide': return start + 'Wide ball.';
    case 'no-ball': return start + (multiDay ? 'No-ball.' : 'No-ball. Free hit to follow.');
    case 'wicket': return start + 'Wicket! ' + wicketText(outcome, bowler) + '.';
    case 'boundary': return start + (outcome.runs === 6 ? 'Six over the rope!' : 'Four to the boundary.');
    case 'runs': return start + (outcome.runs === 1 ? 'They take a single.' : 'They run ' + outcome.runs + '.');
    default: return start + 'No run.';
  }
}

type ContactShot = Exclude<NonNullable<DeliveryShot['shot']>, 'leave' | 'miss'>;
type ShotDirection = NonNullable<DeliveryShot['direction']>;
type CommentaryChoice = (length: number, salt: number) => number;

const narrativeZones: Record<ContactShot, readonly ShotDirection[]> = {
  defence: ['straight', 'cover', 'midOff', 'midOn'],
  push: ['midOn', 'midwicket', 'cover', 'point'],
  drive: ['cover', 'cover', 'midOff', 'straight', 'midOn'],
  cut: ['point', 'third', 'point'],
  pull: ['midwicket', 'squareLeg', 'midwicket'],
  glance: ['fineLeg', 'squareLeg'],
  sweep: ['squareLeg', 'fineLeg', 'midwicket'],
  loft: ['midOn', 'midOff', 'straight', 'midwicket', 'cover'],
};

const narrativeLocations: Record<ShotDirection, string> = {
  third: 'third', point: 'point', cover: 'cover', midOff: 'mid-off', straight: 'straight',
  midOn: 'mid-on', midwicket: 'midwicket', squareLeg: 'square leg', fineLeg: 'fine leg', behind: 'the keeper',
};

const airLocations: Partial<Record<ShotDirection, string>> = { midOn: 'long-on', midOff: 'long-off', cover: 'deep cover' };

const strokeCalls: Record<ContactShot, readonly string[]> = {
  defence: ['Defends with soft hands', 'Gets forward and blocks', 'Stays back and drops it'],
  push: ['Works a push', 'Guides it', 'Punches it off the bat'],
  drive: ['Leans into a drive', 'Drives with a full face', 'Steps into the drive'],
  cut: ['Cuts it away', 'Rocks back and cuts', 'Gets room for the cut'],
  pull: ['Swivels into the pull', 'Pulls it away', 'Gets across and pulls'],
  glance: ['Glances it', 'Flicks it off the pads', 'Turns it neatly'],
  sweep: ['Gets down to sweep', 'Sweeps it around the corner', 'Rolls the wrists on the sweep'],
  loft: ['Gets underneath it', 'Swings through the line', 'Picks it up in the air'],
};

function deliveryChoices(event: DeliveryEvent, seed: CommentaryContext['seed']): CommentaryChoice {
  const key = [seed ?? 0, event.inningsIndex, event.number, event.batterId, event.bowlerId, event.score].join('|');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (length, salt) => {
    let value = Math.imul(hash ^ salt, 0x7feb352d);
    value = Math.imul(value ^ (value >>> 16), 0x846ca68b);
    return Math.floor(((value ^ (value >>> 15)) >>> 0) / 0x100000000 * length);
  };
}

function inferCommentaryShot(event: DeliveryEvent, context: CommentaryContext, pick: CommentaryChoice): DeliveryShot {
  const { batRuns, dismissal, extras } = event;
  if (batRuns === undefined || dismissal === 'lbw' || extras?.wides ||
      (!batRuns && (extras?.byes || extras?.legByes || extras?.noBalls))) return {};
  if (dismissal === 'bowled' || dismissal === 'stumped') return { shot: 'miss', controlled: false };
  const spin = /spin|orthodox|break|chinaman|googly/i.test(context.bowlerStyle ?? '');
  const dot = event.kind === 'dot';
  const dropped = event.fieldingTrace?.kind === 'drop';
  const probe = pick(100, 11);
  if (dot && !dropped && probe < (spin ? 15 : 27)) return { shot: 'leave' };
  if (dot && !dropped && probe < (spin ? 24 : 39)) return { shot: 'miss', controlled: false };

  const caughtBehind = (dismissal === 'caught' || dropped) && context.keeperCatch;
  let choices: readonly ContactShot[];
  if (caughtBehind) choices = ['defence', 'drive', 'cut', 'glance'];
  else if (batRuns === 6) choices = ['loft', 'loft', 'pull', 'loft'];
  else if (batRuns === 4) choices = spin ? ['drive', 'sweep', 'drive', 'cut'] : ['drive', 'drive', 'cut', 'pull', 'glance'];
  else if (dot) choices = ['defence', 'defence', 'defence', 'push', 'drive'];
  else choices = spin ? ['push', 'push', 'drive', 'cut', 'sweep'] : ['push', 'push', 'drive', 'cut', 'glance', 'pull'];
  const shot = choices[pick(choices.length, 23)];
  const skill = context.batter?.attributes?.batting.timing ?? context.batter?.batting ?? 50;
  const quality = pick(100, 37) + (skill - 50) / 5;
  const timing = caughtBehind || (batRuns !== 6 && quality < (dismissal === 'caught' ? 22 : 5)) ? 'edged'
    : quality < (batRuns === 6 ? -4 : 13) ? 'mistimed'
    : quality > (batRuns >= 4 ? 53 : 83) ? 'middled' : 'wellTimed';
  const zones: readonly ShotDirection[] = timing === 'edged'
    ? batRuns ? ['third', 'fineLeg', 'point'] : ['behind', 'third', 'fineLeg']
    : narrativeZones[shot];
  const direction = caughtBehind ? 'behind' : zones[pick(zones.length, 41)];
  return { shot, direction, timing, controlled: timing !== 'edged' && timing !== 'mistimed' && dismissal !== 'caught' && !dropped };
}

function commentaryStroke(detail: DeliveryShot, aerial: boolean, pick: CommentaryChoice) {
  if (!detail.shot) return '';
  if (detail.shot === 'leave') return ['Shoulders arms.', 'Leaves it alone.', 'Lets it pass.'][pick(3, 43)];
  if (detail.shot === 'miss') return ['Plays and misses.', 'Beaten by the delivery.', 'Swings without contact.'][pick(3, 43)];
  const zone = detail.direction ?? 'straight';
  const location = aerial ? airLocations[zone] ?? narrativeLocations[zone] : narrativeLocations[zone];
  if (detail.timing === 'edged') {
    if (zone === 'behind') return 'Takes the edge and carries behind.';
    return 'Takes the edge and goes towards ' + location + '.';
  }
  const call = strokeCalls[detail.shot][pick(strokeCalls[detail.shot].length, 43)];
  if (zone === 'behind') return call + ' towards the keeper.';
  if (detail.shot === 'loft') return call + (zone === 'straight' ? ' and sends it straight back over the bowler.' : ' and sends it over ' + location + '.');
  if (aerial) return call + (zone === 'straight' ? ' high down the ground.' : ' high over ' + location + '.');
  return call + (zone === 'straight' ? ' down the ground.' : ' towards ' + location + '.');
}

function commentaryWicket(event: DeliveryEvent, fielder?: string) {
  switch (event.dismissal) {
    case 'caught': return fielder ? 'Taken by ' + fielder + '.' : 'The catch is held.';
    case 'bowled': return 'The ball hits the stumps. Bowled.';
    case 'lbw': return 'Struck on the pad and given lbw.';
    case 'stumped': return (fielder ?? 'The keeper') + ' takes off the bails with the batter out of the crease.';
    case 'run out': return (fielder ? fielder + ' makes the return. ' : '') + 'The batter is short of the crease. Run out.';
    default: return undefined;
  }
}

function commentaryExtras(extras: DeliveryExtras | undefined) {
  if (!extras) return [];
  return [
    extras.wides > 0 ? (extras.wides === 1 ? 'Called wide.' : extras.wides + ' wides added.') : '',
    extras.noBalls > 0 ? (extras.noBalls === 1 ? 'Called a no-ball.' : 'No-ball, with ' + extras.noBalls + ' penalty runs.') : '',
    extras.byes > 0 ? (extras.byes === 1 ? 'One bye.' : extras.byes + ' byes.') : '',
    extras.legByes > 0 ? (extras.legByes === 1 ? 'One leg bye.' : extras.legByes + ' leg byes.') : '',
  ].filter(Boolean);
}

function commentaryNote(event: DeliveryEvent, context: CommentaryContext) {
  if (typeof context.target === 'number' && event.score >= context.target) return 'Target reached.';
  const milestone = Math.floor((context.batterRuns ?? 0) / 50) * 50;
  if (milestone && event.batRuns && context.batterRuns! - event.batRuns < milestone) {
    return event.batter + ' reaches ' + milestone + '.';
  }
  if (event.kind === 'wicket' && event.dismissal && event.dismissal !== 'run out' && context.bowlerWickets === 5) {
    return 'Five wickets for ' + event.bowler + '.';
  }
  if (event.extras?.noBalls && (context.format === 'T20' || context.format === 'ODI')) return 'Free hit to follow.';
  if (event.freeHit) return 'Free-hit delivery.';
  if (typeof context.target === 'number' && typeof context.ballsRemaining === 'number' && context.ballsRemaining > 0 && context.ballsRemaining <= 12
      && (event.kind === 'wicket' || event.batRuns === 4 || event.batRuns === 6 || event.balls % 6 === 0)) {
    return (context.target - event.score) + ' needed from ' + context.ballsRemaining +
      (context.ballsRemaining === 1 ? ' ball.' : ' balls.');
  }
}

export function describeDelivery(event: DeliveryEvent, context: CommentaryContext = {}, shot?: DeliveryShot): DeliveryPresentation {
  const note = commentaryNote(event, context);
  if (event.batRuns === undefined) return { text: event.text, ...(note ? { note } : {}) };
  const pick = deliveryChoices(event, context.seed);
  const detail = shot ?? inferCommentaryShot(event, context, pick);
  const { batRuns, extras, dismissal } = event;
  const fielder = context.fielder;
  const fielding = event.fieldingTrace?.kind ?? fieldingFromOutcome(dismissal, batRuns, event.completedRuns ?? 0, Boolean(fielder));
  const boundary = context.boundaryMetres;
  const power = context.batter?.attributes?.batting.power ?? context.batter?.batting ?? 50;
  const carryMetres = batRuns === 6 && typeof boundary === 'number' && boundary >= 45 && boundary <= 100
    ? Math.min(124, Math.round(boundary + 4 + pick(14, 53) + power / 18 + (detail.timing === 'middled' ? 5 : 0)))
    : undefined;

  const parts = commentaryExtras(extras);
  const aerialChance = (dismissal === 'caught' || fielding === 'drop') && !context.keeperCatch && detail.shot === 'loft';
  const stroke = commentaryStroke(detail, batRuns === 6 || aerialChance, pick);
  if (stroke) parts.push(stroke);

  if (fielder && fielding === 'drop') parts.push('Dropped by ' + fielder + '.');
  if (fielder && fielding === 'boundaryStop') parts.push(fielder + ' cuts it off before the rope.');

  const wicket = commentaryWicket(event, fielder);
  if (wicket) {
    if (batRuns) parts.push(batRuns === 1 ? 'One run completed off the bat.' : batRuns + ' runs completed off the bat.');
    parts.push(wicket);
  }
  else if (batRuns === 6) {
    parts.push(carryMetres === undefined ? 'Six.' : 'Six. Estimated carry ' + carryMetres + ' m.');
  } else if (batRuns === 4) {
    parts.push(fielder ? 'Beats ' + fielder + ' and runs away for four.' : 'Gets through to the rope for four.');
  } else if (batRuns) {
    if (fielder && fielding === 'return') parts.push(fielder + ' gathers and returns it.');
    parts.push(batRuns === 1 ? 'One off the bat.' : batRuns + ' off the bat.');
  } else if (event.legal && event.runs === 0) parts.push('No run.');

  const text = parts.length ? event.bowler + ' to ' + event.batter + '. ' + parts.join(' ') : event.text;
  return { ...detail, text, ...(note ? { note } : {}), ...(fielding ? { fielding } : {}),
    ...(fielder ? { fielder } : {}), ...(event.fieldingTrace ? { fielderId: event.fieldingTrace.fielderId } : {}),
    ...(carryMetres === undefined ? {} : { carryMetres }) };
}

export function describeMatchDelivery(match: Readonly<MatchState>, innings: Readonly<Innings>, event: DeliveryEvent,
  { shot, batterRuns, bowlerWickets, maxBalls }: { shot?: DeliveryShot; batterRuns?: number; bowlerWickets?: number; maxBalls?: number } = {},
): DeliveryPresentation {
  const batting = innings.teamId === match.home.id ? match.home : match.away;
  const bowling = innings.bowlingTeamId === match.home.id ? match.home : match.away;
  const batter = batting.players.find(player => player.id === event.batterId);
  const bowler = bowling.players.find(player => player.id === event.bowlerId);
  const fielderId = event.fieldingTrace?.fielderId ?? event.fielderId;
  const fielder = bowling.players.find(player => player.id === fielderId);
  const delivered = innings.events;
  if (delivered[0]?.number === 1) {
    if (batterRuns === undefined && event.batRuns) batterRuns = delivered.slice(0, event.number)
      .reduce((total, ball) => total + (ball.batterId === event.batterId ? ball.batRuns ?? 0 : 0), 0);
    if (bowlerWickets === undefined && event.dismissal && event.dismissal !== 'run out') {
      bowlerWickets = delivered.slice(0, event.number).filter(ball => ball.bowlerId === event.bowlerId &&
        ball.dismissal && ball.dismissal !== 'run out').length;
    }
  }
  const balls = maxBalls ?? (match.overs == null ? undefined : match.overs * 6);
  return describeDelivery(event, {
    seed: [match.format, batting.id, bowling.id].join('|'), format: match.format, batter, bowlerStyle: bowler?.style, fielder: fielder?.name,
    keeperCatch: fielder !== undefined && fielder.id === bowling.wicketKeeperId,
    boundaryMetres: match.pitchProfile?.boundaryMetres, target: innings.target,
    ballsRemaining: balls === undefined ? undefined : balls - event.balls, batterRuns, bowlerWickets,
  }, shot);
}

export function deliveryContact(presentation?: DeliveryPresentation) {
  if (!presentation?.timing) return '';
  const timing = { middled: 'Middled', wellTimed: 'Well timed', mistimed: 'Mistimed', edged: 'Edged' }[presentation.timing];
  return presentation.controlled === undefined ? timing
    : timing + (presentation.controlled ? ' · Controlled' : ' · Uncontrolled');
}

function endInnings(match: MatchState, innings: Innings, battingTeam: Team, bowlingTeam: Team): void {
  if (match.inningsIndex === 0) {
    match.target = innings.runs + 1;
    match.inningsIndex = 1;
    match.innings.push(inningsFor(bowlingTeam, battingTeam, match.target, 1, match.engineVersion === 'v2'));
    return;
  }

  match.status = 'complete';
  const difference = innings.runs - match.innings[0].runs;
  if (difference > 0) {
    const margin = wicketLimit(match) - innings.wickets;
    match.result = {
      winnerId: battingTeam.id,
      margin,
      type: 'wickets',
      text: battingTeam.name + ' won by ' + margin + (margin === 1 ? ' wicket' : ' wickets')
    };
  } else if (difference < 0) {
    const margin = -difference;
    match.result = {
      winnerId: bowlingTeam.id,
      margin,
      type: 'runs',
      text: bowlingTeam.name + ' won by ' + margin + (margin === 1 ? ' run' : ' runs')
    };
  } else {
    match.result = { winnerId: null, margin: 0, type: 'tie', text: 'Match tied' };
  }
}

function teamTotal(match: MatchState, teamId: Identifier): number {
  return match.innings.reduce((total, innings) => total + (innings.teamId === teamId ? innings.runs : 0), 0);
}

function openLongInnings(match: MatchState, battingId: Identifier, target: number | null = null): void {
  const batting = teamFor(match, battingId);
  const bowling = battingId === match.home.id ? match.away : match.home;
  const number = match.innings.some((innings) => innings.teamId === battingId) ? 2 : 1;
  match.innings.push(inningsFor(batting, bowling, target, number, match.engineVersion === 'v2'));
  match.inningsIndex = match.innings.length - 1;
  match.target = target;
  match.clock!.ballAge = 0;
}

function finishLongMatch(match: MatchState, type: ResultType, winnerId: Identifier | null = null, margin = 0): void {
  const winner = winnerId === null ? null : teamFor(match, winnerId);
  let text = type === 'draw' ? 'Match drawn' : 'Match tied';
  if (winner) {
    const unit = type === 'wickets' ? 'wicket' : 'run';
    const inningsVictory = type === 'innings' ? 'an innings and ' : '';
    text = winner.name + ' won by ' + inningsVictory + margin + ' ' + unit + (margin === 1 ? '' : 's');
  }
  match.status = 'complete';
  match.result = { winnerId, margin, type, text };
}

export function chooseFollowOn(match: MatchState, enforce: boolean): boolean {
  if (match.status !== 'live' || !pendingFollowOn(match) || typeof enforce !== 'boolean') return false;
  match.followOn!.decision = enforce;
  openLongInnings(match, match.innings[enforce ? 1 : 0].teamId);
  return true;
}

function resolveFollowOn(match: MatchState): void {
  const { lead, minimumLead } = match.followOn!;
  const remainingOvers = match.clock!.remainingBalls / 6;
  const enforce = remainingOvers < 160 || (lead >= minimumLead + 100 && match.innings[1].balls < 360);
  chooseFollowOn(match, enforce);
}

function endLongInnings(match: MatchState, reason: InningsEnd): void {
  const innings = currentInnings(match);
  innings.endReason = reason;
  const index = match.inningsIndex;
  const { teamId, bowlingTeamId } = innings;
  const difference = teamTotal(match, teamId) - teamTotal(match, bowlingTeamId);
  if (index === 3 && reason !== 'time') {
    if (difference > 0) finishLongMatch(match, 'wickets', teamId, 10 - innings.wickets);
    else if (difference < 0) finishLongMatch(match, 'runs', bowlingTeamId, -difference);
    else finishLongMatch(match, 'tie');
    return;
  }
  if (index === 2 && difference < 0 && reason !== 'time') {
    finishLongMatch(match, 'innings', bowlingTeamId, -difference);
    return;
  }
  if (match.clock!.remainingBalls === 0) {
    finishLongMatch(match, 'draw');
    return;
  }
  if (index === 1 && -difference >= FORMATS[match.format].followOnLead!) {
    match.followOn = {
      teamId: bowlingTeamId,
      eligible: true,
      lead: -difference,
      minimumLead: FORMATS[match.format].followOnLead!,
      decision: null
    };
    if (!humanControls(match, bowlingTeamId)) resolveFollowOn(match);
    return;
  }
  openLongInnings(match, bowlingTeamId, index === 2 ? difference + 1 : null);
}

export function canDeclare(match: MatchState): boolean {
  if (!match.clock || match.status !== 'live' || match.inningsIndex === 3 || pendingFollowOn(match)) return false;
  return currentInnings(match).events.length > 0;
}

export function declareInnings(match: MatchState): boolean {
  if (!canDeclare(match)) return false;
  endLongInnings(match, 'declared');
  return true;
}

export function canTakeNewBall(match: MatchState): boolean {
  if (match.status !== 'live' || !match.clock || pendingFollowOn(match)) return false;
  const innings = currentInnings(match);
  return innings.bowlerId === null && match.clock.ballAge >= NEW_BALL_AGE;
}

export function takeNewBall(match: MatchState): boolean {
  if (!canTakeNewBall(match)) return false;
  const innings = currentInnings(match);
  innings.newBallAt = innings.balls;
  innings.newBalls += 1;
  match.clock!.ballAge = 0;
  return true;
}

function updateClock(match: MatchState, innings: Innings): void {
  const clock = match.clock!;
  clock.balls += 1;
  clock.remainingBalls -= 1;
  clock.day = Math.min(clock.days, Math.floor(clock.balls / clock.ballsPerDay) + 1);
  const session = Math.min(clock.days * SESSIONS.length - 1, Math.floor(clock.balls / (clock.ballsPerDay / SESSIONS.length)));
  clock.session = SESSIONS[session % SESSIONS.length];
  clock.ballAge = innings.balls - innings.newBallAt;
}

function wantsDeclaration(match: MatchState, innings: Innings): boolean {
  const sessionsLeft = match.clock!.remainingBalls / BALLS_PER_SESSION;
  const threshold = match.practiceRedBallCalibration?.declarations ?? 1;
  if (match.inningsIndex === 0) return innings.runs >= 570 * threshold;
  const lead = teamTotal(match, innings.teamId) - teamTotal(match, innings.bowlingTeamId);
  if (match.inningsIndex === 1) return innings.runs >= 425 * threshold && lead >= 160 && sessionsLeft <= 5;
  const defendable = limit(50 + sessionsLeft * 72, 210, 400);
  const lateThreshold = match.practiceRedBallCalibration?.lateDeclarations ?? threshold;
  return match.inningsIndex === 2 && sessionsLeft >= 0.4 && lead >= defendable * lateThreshold;
}

function prepareDelivery(match: MatchState, automatic: boolean): void {
  if (!match.clock) return;
  if (pendingFollowOn(match)) {
    if (!automatic && (match.humanTeamIds?.length ?? 0) > 1) return;
    resolveFollowOn(match);
  }
  const innings = currentInnings(match);
  if (innings.bowlerId !== null) return;
  const canControlBatting = automatic || !humanControls(match, innings.teamId);
  if (canControlBatting && canDeclare(match) && wantsDeclaration(match, innings)) {
    declareInnings(match);
    if (pendingFollowOn(match) && automatic) resolveFollowOn(match);
  } else if ((automatic || !humanControls(match, innings.bowlingTeamId)) && canTakeNewBall(match)) {
    takeNewBall(match);
  }
}

function addWeightedWorkload(match: MatchState, batter: Player, bowler: Player, outcome: Delivery, previousDay?: number): void {
  const workPerOver = bowlingStyle(bowler.style) === 'pace' ? .030 : .018;
  const staminaFactor = 1 - .35 * formSkill(bowler, bowler.attributes!.bowling.stamina);
  bowler.matchFatigue = limit(matchFatigue(bowler) + workPerOver / 6 * staminaFactor, 0, 1);
  if (outcome.legal || outcome.batRuns) {
    batter.matchFatigue = limit(matchFatigue(batter) + .016 / 6, 0, 1);
  }
  if (match.clock && previousDay !== match.clock.day) {
    for (const team of [match.home, match.away]) {
      for (const player of team.players) player.matchFatigue = matchFatigue(player) * .65;
    }
  }
}

export function playBall(match: MatchState, automatic = false): DeliveryEvent | null {
  if (match.status !== 'live') return null;
  const calibration = match.t20Calibration;
  const profile = calibration && T20_LEAGUE_CALIBRATIONS[calibration.version];
  if (calibration?.version === T20_ERA_AWARE_RULES.version && !validEraWeight(calibration.eraWeight)) {
    throw new Error('This match needs its original T20 era weight.');
  }
  if (calibration && profile && 'modelFingerprint' in profile && (calibration.modelFingerprint !== profile.modelFingerprint ||
      ('baseModelFingerprint' in profile && profile.baseModelFingerprint !== t20LearnedV1.fingerprint))) {
    throw new Error('This match needs its original trained T20 model.');
  }
  const weighted = usesWeightedEngine(match.engineVersion);
  prepareDelivery(match, automatic);
  if (match.status !== 'live' || pendingFollowOn(match)) return null;
  const innings = currentInnings(match);
  const battingTeam = teamFor(match, innings.teamId);
  const bowlingTeam = teamFor(match, innings.bowlingTeamId);
  if (innings.bowlerId === null) {
    innings.bowlerId = selectBowler(match, innings, bowlingTeam);
    innings.nextBowlerId = null;
  }

  const batter = battingTeam.players[innings.striker];
  const bowler = bowlingTeam.players.find((player) => player.id === innings.bowlerId)!;
  const batRow = innings.batting[innings.striker];
  const bowlRow = innings.bowling.find((row) => row.id === bowler.id)!;
  const over = Math.floor(innings.balls / 6) + '.' + ((innings.balls % 6) + 1);
  const wasFreeHit = innings.freeHit;
  const timeOfDelivery = match.clock ? { day: match.clock.day, session: match.clock.session } : {};
  const outcome = weighted
    ? weightedDelivery(match, innings, batter, bowler, bowlingTeam)
    : delivery(match, innings, batter, bowler, bowlingTeam);
  const detail = outcome.detail;
  const bowlerRuns = detail ? outcome.runs - detail.extras.byes - detail.extras.legByes : outcome.runs;
  innings.runs += outcome.runs;
  innings.overRuns += bowlerRuns;
  bowlRow.runs += bowlerRuns;

  if (outcome.legal) {
    innings.balls += 1;
    bowlRow.balls += 1;
    batRow.balls += 1;
    innings.freeHit = false;
    if (match.clock) updateClock(match, innings);
  } else if (!detail) {
    innings.extras.total += outcome.runs - outcome.batRuns;
    if (outcome.kind === 'wide') {
      innings.extras.wides += 1;
      bowlRow.wides += 1;
    } else {
      innings.extras.noBalls += 1;
      bowlRow.noBalls += 1;
      innings.freeHit = !match.clock;
    }
  }
  if (detail) {
    const { wides, noBalls, byes, legByes } = detail.extras;
    innings.extras.wides += wides;
    innings.extras.noBalls += noBalls;
    innings.extras.byes = (innings.extras.byes ?? 0) + byes;
    innings.extras.legByes = (innings.extras.legByes ?? 0) + legByes;
    innings.extras.total += wides + noBalls + byes + legByes;
    bowlRow.wides += wides;
    bowlRow.noBalls += noBalls;
    if (noBalls) {
      innings.freeHit = !match.clock;
      if (outcome.batRuns) batRow.balls += 1;
    }
    addWeightedWorkload(match, batter, bowler, outcome, timeOfDelivery.day);
  }

  batRow.runs += outcome.batRuns;
  if (outcome.batRuns === 4) batRow.fours += 1;
  if (outcome.batRuns === 6) batRow.sixes += 1;
  if (outcome.kind === 'wicket') {
    innings.wickets += 1;
    if (outcome.mode !== 'run out') bowlRow.wickets += 1;
    batRow.dismissal = wicketText(outcome, bowler);
  }

  const fieldingTrace = match.fieldingTraceVersion === 1 && detail ? acceptedFieldingTrace(outcome, detail) : undefined;
  const event: DeliveryEvent = {
    inningsIndex: match.inningsIndex,
    number: innings.events.length + 1,
    legal: outcome.legal,
    over,
    runs: outcome.runs,
    batterId: batter.id,
    bowlerId: bowler.id,
    batter: batter.name,
    bowler: bowler.name,
    kind: outcome.kind,
    text: commentary(outcome, batter, bowler, Boolean(match.clock)),
    score: innings.runs,
    wickets: innings.wickets,
    balls: innings.balls,
    freeHit: wasFreeHit,
    ...timeOfDelivery,
    ...(detail ? {
      batRuns: outcome.batRuns,
      extras: detail.extras,
      completedRuns: detail.completedRuns,
      bowlerRuns,
      ...(outcome.kind === 'wicket' ? { dismissedPlayerId: batter.id, dismissal: outcome.mode } : {}),
      ...(detail.fielderId === undefined ? {} : { fielderId: detail.fielderId }),
      ...(fieldingTrace ? { fieldingTrace } : {})
    } : {})
  };
  innings.events.push(event);

  const overComplete = outcome.legal && innings.balls % 6 === 0;
  if (overComplete) {
    if (innings.overRuns === 0) bowlRow.maidens += 1;
    innings.previousBowlerId = innings.bowlerId;
    innings.bowlerId = null;
    innings.overRuns = 0;
  }

  const targetReached = innings.target !== null && innings.runs >= innings.target;
  const allOut = innings.wickets === wicketLimit(match);
  const oversComplete = !match.clock && innings.balls === match.overs! * 6;
  const timeExpired = match.clock?.remainingBalls === 0;
  if (allOut || oversComplete || targetReached || timeExpired) {
    const reason = targetReached ? 'target' : allOut ? 'all-out' : oversComplete ? 'overs' : 'time';
    if (match.clock) {
      endLongInnings(match, reason);
    } else {
      innings.endReason = reason;
      endInnings(match, innings, battingTeam, bowlingTeam);
    }
    return event;
  }

  if (outcome.kind === 'wicket') {
    innings.striker = innings.nextBatter;
    innings.batting[innings.nextBatter].started = true;
    innings.nextBatter += 1;
  } else if ((detail?.completedRuns ?? outcome.batRuns) % 2 !== 0) {
    [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
  }
  if (overComplete) [innings.striker, innings.nonStriker] = [innings.nonStriker, innings.striker];
  return event;
}

export type DeliveryObserver = (event: DeliveryEvent, innings: Innings) => void;

export function playOver(match: MatchState, automatic = false, observe?: DeliveryObserver): DeliveryEvent[] {
  if (match.status !== 'live') return [];
  const events = [];
  while (match.status === 'live') {
    const event = playBall(match, automatic);
    if (!event) break;
    events.push(event);
    observe?.(event, match.innings[event.inningsIndex]);
    if (match.inningsIndex !== event.inningsIndex || pendingFollowOn(match) || (event.legal && event.balls % 6 === 0)) break;
  }
  return events;
}

export function playSession(match: MatchState): DeliveryEvent[] {
  if (!match.clock || match.status !== 'live') return [];
  const { day, session } = match.clock;
  const events = [];
  while (match.status === 'live' && !pendingFollowOn(match) && match.clock.day === day && match.clock.session === session) {
    const event = playBall(match);
    if (event) events.push(event);
  }
  return events;
}

export function simulate(match: MatchState, observe?: DeliveryObserver): MatchState {
  while (match.status === 'live') playOver(match, true, observe);
  return match;
}

export function playSuperOver({ firstBattingId, ...options }: SuperOverOptions = {}, observe?: DeliveryObserver): MatchState {
  const match = createMatch({ ...options, format: 'T20' });
  if (firstBattingId === match.home.id || firstBattingId === match.away.id) {
    const batting = teamFor(match, firstBattingId);
    const bowling = batting.id === match.home.id ? match.away : match.home;
    match.innings[0] = inningsFor(batting, bowling, null, 1, match.engineVersion === 'v2');
    match.toss = null;
  }
  match.superOver = true;
  match.overs = 1;
  return simulate(match, observe);
}
