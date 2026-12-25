import type { DeliveryMatch, DeliveryPitch, DeliveryScenario } from './delivery-model';
import type { AttributeGroup, MatchPlan, PlayerAttributes, SquadPlayer } from './production-data';
import type { LimitedOversCalibration } from '../../match-engine/src/engine';
import { countBowlerDismissals, type BowlerDismissalCounts } from './bowler-dismissals';
import { limitedObservations, type AuditCounts } from './realism-observations';

type RatingsGroup = Exclude<keyof DeliveryScenario, 'match'>;
type SkillGroup = Exclude<keyof PlayerAttributes, 'consistency'>;
type FieldPreset = DeliveryMatch['field'];

export type PracticeFormat = 'T20' | 'ODI';

export interface PracticeInningsOptions {
  format?: PracticeFormat;
  lineup: readonly SquadPlayer[];
  plan: MatchPlan;
  opposition?: { lineup: readonly SquadPlayer[]; plan: MatchPlan };
  pitch: DeliveryPitch;
  pitchLabel?: string;
  batterId: string;
  bowlerId: string;
  keeperId: string;
  fielderId?: string;
  ratings: Partial<Record<RatingsGroup, AttributeGroup>>;
  matchEdits?: Partial<DeliveryMatch>;
  scoringOdds?: number;
  calibration?: LimitedOversCalibration;
  baselineScoringOdds?: number;
  baselineCalibration?: LimitedOversCalibration;
  chaseTarget?: number;
  audit?: boolean;
  seed: number;
}

interface PracticePlayer {
  id: string;
  name: string;
  batting?: number;
  bowling?: number;
  fielding?: number;
  keeping?: number;
  form?: number;
  fatigue?: number;
  style?: string;
  attributes: PlayerAttributes;
}

interface PracticeTeam {
  id: string;
  name: string;
  players: PracticePlayer[];
  bowlingOrder: string[];
  wicketKeeperId?: string;
  battingIntent: string;
  fieldPreset: FieldPreset;
}

interface PracticeMatchOptions {
  home: PracticeTeam;
  away: PracticeTeam;
  format: PracticeFormat;
  engineVersion: 'v2';
  pitch: string;
  pitchProfile: DeliveryPitch;
  seed: number;
  toss?: 'bat' | 'bowl';
  tossTeamId?: string;
}

interface PracticeEnginePlayer {
  id: string;
  form: number;
  attributes?: { consistency?: number };
  matchFormOffset?: number;
}

export interface InningsBattingRow {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  started: boolean;
  dismissal: string | null;
}

export interface InningsBowlingRow {
  id: string;
  name: string;
  balls: number;
  runs: number;
  wickets: number;
}

interface PracticeInnings {
  teamId: string;
  runs: number;
  wickets: number;
  balls: number;
  extras: { total: number; wides: number; noBalls: number; byes?: number; legByes?: number };
  batting: InningsBattingRow[];
  bowling: InningsBowlingRow[];
  endReason: string | null;
  target?: number | null;
  events?: { legal: boolean; over: number; runs: number; batRuns?: number; kind: string; dismissal?: string }[];
}

interface PracticeMatch {
  practiceScoringOdds?: number;
  practiceCalibration?: LimitedOversCalibration;
  toss: { teamId: string } | null;
  home: { players: PracticeEnginePlayer[] };
  away: { players: PracticeEnginePlayer[] };
  innings: PracticeInnings[];
  target?: number | null;
}

export interface DeliveryInningsEngine {
  createMatch(options: PracticeMatchOptions): PracticeMatch;
  playBall(match: PracticeMatch, automatic: boolean): unknown;
}

export interface PracticeInningsResult {
  runs: number;
  wickets: number;
  runOuts: number;
  dismissals: BowlerDismissalCounts;
  balls: number;
  overs: string;
  extras: PracticeInnings['extras'];
  batting: InningsBattingRow[];
  bowling: InningsBowlingRow[];
  allOut: boolean;
  phases: InningsPhase[];
  audit?: AuditCounts;
}

export interface InningsPhase {
  balls: number;
  runs: number;
  wickets: number;
  dots: number;
  fours: number;
  sixes: number;
}

const newPhase = (): InningsPhase => ({ balls: 0, runs: 0, wickets: 0, dots: 0, fours: 0, sixes: 0 });
export const emptyPhases = () => [newPhase(), newPhase(), newPhase()];

export const practicePhaseLimits = { T20: [36, 90], ODI: [60, 240] } as const;

function phaseTotals(events: PracticeInnings['events'], format: PracticeFormat): InningsPhase[] {
  const phases = emptyPhases();
  const [powerplay, death] = practicePhaseLimits[format];
  let balls = 0;
  for (const event of events ?? []) {
    const phase = phases[balls < powerplay ? 0 : balls < death ? 1 : 2];
    if (event.legal) {
      balls++;
      phase.balls++;
      if (event.runs === 0) phase.dots++;
    }
    phase.runs += event.runs;
    if (event.kind === 'wicket') phase.wickets++;
    if (event.batRuns === 4) phase.fours++;
    if (event.batRuns === 6) phase.sixes++;
  }
  return phases;
}

export interface PracticeInningsComparison {
  before: PracticeInningsResult;
  after: PracticeInningsResult;
}

const battingSide = 'lab-batting';
const bowlingSide = 'lab-bowling';
const styles = { pace: 'Pace', finger: 'Finger spin', wrist: 'Wrist spin' };
const playerConditions = new Set(['form', 'fatigue', 'consistency', 'draw']);

export function getDeliveryInningsEngine(): DeliveryInningsEngine | undefined {
  const engine = (globalThis as { CricketEngine?: DeliveryInningsEngine }).CricketEngine;
  return typeof engine?.createMatch === 'function' && typeof engine.playBall === 'function' ? engine : undefined;
}

function practicePlayer(player: SquadPlayer): PracticePlayer {
  const attributes = player.attributes;
  return {
    id: player.id,
    name: player.name,
    batting: player.batting,
    bowling: player.bowling,
    fielding: player.fielding,
    keeping: player.keeping,
    form: player.form,
    fatigue: player.fatigue,
    style: player.style || player.bowlingStyle,
    attributes: {
      batting: { ...attributes?.batting },
      bowling: { ...attributes?.bowling },
      fielding: { ...attributes?.fielding },
      keeping: { ...attributes?.keeping },
      consistency: attributes?.consistency,
    },
  };
}

function applyPlayerRatings(player: PracticePlayer, group: SkillGroup, change: AttributeGroup, formDraws: Map<string, number>) {
  const skillEdits: Record<string, number> = {};
  for (const [key, value] of Object.entries(change)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (!playerConditions.has(key)) skillEdits[key] = value;
    else if (key === 'form' || key === 'fatigue') player[key] = value;
    else if (key === 'consistency') player.attributes.consistency = value;
    else formDraws.set(player.id, value);
  }
  player.attributes[group] = { ...player.attributes[group], ...skillEdits };
}

function fieldPreset(value: string | undefined): FieldPreset {
  return value === 'attacking' || value === 'boundary' ? value : 'balanced';
}

function prepareMatch(options: PracticeInningsOptions, after: boolean) {
  const { lineup, plan, ratings } = options;
  const opposing = options.opposition ?? { lineup, plan };
  const matchEdits = after ? options.matchEdits : undefined;
  const battingFormDraws = new Map<string, number>();
  const bowlingFormDraws = new Map<string, number>();
  const battingPlayers = lineup.map(practicePlayer);
  const bowlingPlayers = opposing.lineup.map(practicePlayer);
  const opposingIds = new Set(opposing.lineup.map(player => player.id));
  const keeperId = opposingIds.has(options.keeperId) ? options.keeperId
    : opposingIds.has(opposing.plan.keeperId ?? '') ? opposing.plan.keeperId : undefined;

  if (after) {
    const editedBatter = battingPlayers.find(player => player.id === options.batterId);
    const editedBowler = bowlingPlayers.find(player => player.id === options.bowlerId);
    const editedKeeper = bowlingPlayers.find(player => player.id === keeperId && player.id === options.keeperId);
    if (editedBatter && ratings.batter) applyPlayerRatings(editedBatter, 'batting', ratings.batter, battingFormDraws);
    if (ratings.fielders) {
      for (const player of bowlingPlayers) {
        if (options.fielderId ? player.id === options.fielderId : player.id !== keeperId) {
          applyPlayerRatings(player, 'fielding', ratings.fielders, bowlingFormDraws);
        }
      }
    }
    if (editedBowler && ratings.bowler) applyPlayerRatings(editedBowler, 'bowling', ratings.bowler, bowlingFormDraws);
    if (editedBowler && matchEdits?.style) editedBowler.style = styles[matchEdits.style];
    if (editedKeeper && ratings.keeper) applyPlayerRatings(editedKeeper, 'keeping', ratings.keeper, bowlingFormDraws);
  }

  const config: PracticeMatchOptions = {
    home: {
      id: battingSide,
      name: 'Playing XI',
      players: battingPlayers,
      bowlingOrder: [...(plan.bowlers ?? [])],
      wicketKeeperId: options.opposition ? plan.keeperId : keeperId,
      battingIntent: matchEdits?.intent ?? plan.intent,
      fieldPreset: fieldPreset(plan.fieldPreset),
    },
    away: {
      id: bowlingSide,
      name: 'Practice XI',
      players: bowlingPlayers,
      bowlingOrder: [...(opposing.plan.bowlers ?? [])],
      wicketKeeperId: keeperId,
      battingIntent: opposing.plan.intent,
      fieldPreset: fieldPreset(matchEdits?.field ?? opposing.plan.fieldPreset),
    },
    format: options.format ?? 'T20',
    engineVersion: 'v2',
    pitch: options.pitchLabel ?? 'Balanced',
    pitchProfile: after ? { ...options.pitch, ...ratings.pitch } : { ...options.pitch },
    seed: options.seed,
  };
  return { config, battingFormDraws, bowlingFormDraws };
}

function applyFormDraws(players: PracticeEnginePlayer[], draws: Map<string, number>) {
  for (const player of players) {
    const draw = draws.get(player.id);
    if (draw !== undefined) {
      const consistency = player.attributes?.consistency ?? 60;
      player.matchFormOffset = 4 * (player.form - 50) / 50 + (1 - consistency / 100) * draw;
    }
  }
}

function playPracticeInnings(
  engine: DeliveryInningsEngine,
  setup: ReturnType<typeof prepareMatch>,
  tossWinner: string,
  scoringOdds?: number,
  calibration?: LimitedOversCalibration,
  chaseTarget?: number,
  audit?: boolean,
): PracticeInningsResult {
  const match = engine.createMatch({
    ...setup.config,
    tossTeamId: tossWinner,
    toss: (tossWinner === battingSide) === (chaseTarget === undefined) ? 'bat' : 'bowl',
  });
  applyFormDraws(match.home.players, setup.battingFormDraws);
  applyFormDraws(match.away.players, setup.bowlingFormDraws);

  function finish(innings: PracticeInnings) {
    for (let attempts = 0; innings.endReason === null && attempts < 1200; attempts++) {
      if (!engine.playBall(match, true)) break;
    }
    if (!innings.endReason) throw new Error('The practice innings could not finish.');
  }

  if (chaseTarget !== undefined) {
    finish(match.innings[0]);
    match.innings[0].runs = chaseTarget - 1;
    match.innings[1].target = chaseTarget;
    match.target = chaseTarget;
  }
  const innings = match.innings[chaseTarget === undefined ? 0 : 1];
  if (innings?.teamId !== battingSide) throw new Error('The practice batting order could not be set.');
  if (scoringOdds !== undefined && scoringOdds !== 1) match.practiceScoringOdds = scoringOdds;
  if (calibration) match.practiceCalibration = calibration;
  finish(innings);

  return {
    runs: innings.runs,
    wickets: innings.wickets,
    runOuts: innings.events?.filter(event => event.dismissal === 'run out').length ?? 0,
    dismissals: countBowlerDismissals(innings.events),
    balls: innings.balls,
    overs: Math.floor(innings.balls / 6) + '.' + innings.balls % 6,
    extras: { ...innings.extras },
    batting: innings.batting.map(row => ({ ...row })),
    bowling: innings.bowling.map(row => ({ ...row })),
    allOut: innings.endReason === 'all-out',
    phases: phaseTotals(innings.events, setup.config.format),
    ...(audit ? { audit: limitedObservations(innings.events ?? [], setup.config.format, chaseTarget) } : {}),
  };
}

function baselineSetup(engine: DeliveryInningsEngine, options: PracticeInningsOptions) {
  const lineups = options.opposition ? [options.lineup, options.opposition.lineup] : [options.lineup];
  if (lineups.some(lineup => lineup.length !== 11 || new Set(lineup.map(player => player.id)).size !== 11)) {
    throw new Error(`Choose eleven different players for each ${options.format ?? 'T20'} side.`);
  }
  const setup = prepareMatch(options, false);
  const tossWinner = engine.createMatch(setup.config).toss?.teamId;
  if (!tossWinner) throw new Error('The practice innings could not be set up.');
  return { setup, tossWinner };
}

export function simulatePracticeInnings(engine: DeliveryInningsEngine, options: PracticeInningsOptions): PracticeInningsResult {
  const { setup, tossWinner } = baselineSetup(engine, options);
  return playPracticeInnings(engine, setup, tossWinner, options.baselineScoringOdds, options.baselineCalibration, options.chaseTarget, options.audit);
}

export function comparePracticeInnings(engine: DeliveryInningsEngine, options: PracticeInningsOptions): PracticeInningsComparison {
  const { setup, tossWinner } = baselineSetup(engine, options);
  return {
    before: playPracticeInnings(engine, setup, tossWinner, options.baselineScoringOdds, options.baselineCalibration, options.chaseTarget, options.audit),
    after: playPracticeInnings(engine, prepareMatch(options, true), tossWinner, options.scoringOdds, options.calibration, options.chaseTarget, options.audit),
  };
}

