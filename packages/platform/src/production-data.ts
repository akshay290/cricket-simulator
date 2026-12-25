export type MatchFormat = 'FC' | 'T20' | 'ODI';
export type ProductionRoute = 'squad' | 'matchweek' | 'account';
export type AttributeGroup = Readonly<Partial<Record<string, number>>>;

export interface PlayerAttributes {
  batting?: AttributeGroup;
  bowling?: AttributeGroup;
  fielding?: AttributeGroup;
  keeping?: AttributeGroup;
  consistency?: number;
}

export interface SquadPlayer {
  id: string;
  name: string;
  role: string;
  age?: number;
  style?: string;
  bowlingStyle?: string;
  hand?: string;
  battingHand?: string;
  batting?: number;
  bowling?: number;
  fielding?: number;
  keeping?: number;
  fatigue?: number;
  form?: number;
  fitness?: number;
  wage?: number;
  available?: boolean;
  attributes?: PlayerAttributes;
}

export interface MatchPlan {
  intent: string;
  toss: string;
  pitch: string;
  keeperId?: string;
  bowlers?: string[];
  fieldPreset?: string;
}

export interface MatchFixture {
  id: string;
  opponent: string;
  format: MatchFormat;
  venue?: string;
  home?: boolean;
  round?: number;
}

export interface ProductionData {
  club: { name: string; budget: number };
  season: number;
  round: number;
  squadFormat: MatchFormat;
  allowedFormats?: MatchFormat[];
  squad: SquadPlayer[];
  lineupIds: string[];
  leagueHref?: string;
  matchHref?: string;
  fixtureLineupIds?: string[];
  plan: MatchPlan;
  pitchProfile?: Readonly<Partial<Record<string, number>>>;
  pitchLabel?: string;
  fixture: MatchFixture | null;
  match: { status: string; result?: { text?: string }; engineVersion?: 'v1' | 'v2' } | null;
  week?: {
    phase: string;
    openedAt?: number | null;
    orderLockAt?: number | null;
    kickoffAt?: number | null;
    closedAt?: number | null;
  };
  finance?: { cash: number; committed: number; available: number; projectedNet?: number | null };
  ledger?: { id?: string | number; description?: string; category?: string; amount: number; balance: number }[];
  lastResult?: { text: string; format?: string; opponent?: string; round?: number };
  seasonFinished?: boolean;
  blocked?: string | null;
}

export interface DeliveryLabData {
  sourceKey: string;
  clubName: string;
  squad: SquadPlayer[];
  format: MatchFormat;
  lineupIds: string[];
  plan: MatchPlan;
  t20LineupIds: string[];
  t20Plan: MatchPlan;
  opposition?: { lineup: SquadPlayer[]; plan: MatchPlan };
  t20PitchProfile?: Readonly<Partial<Record<string, number>>>;
  t20PitchLabel: string;
  practice?: {
    format: 'T20' | 'ODI';
    lineupIds: string[];
    plan: MatchPlan;
    pitchLabel: string;
  };
  pitchProfile?: Readonly<Partial<Record<string, number>>>;
  pitchLabel?: string;
  backHref?: string;
}

export const formats: Record<MatchFormat, string> = {
  FC: 'First-class',
  T20: 'T20',
  ODI: 'One-day',
};

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export function currency(amount: number | null | undefined) {
  return typeof amount === 'number' && Number.isFinite(amount) ? money.format(amount) : '—';
}

export function grade(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : '—';
}
