import type { DeliveryEvent, Identifier, MatchState, Player, describeMatchDelivery } from '../../match-engine/src/engine';

export const shotLabels = {
  defence: 'Defence', push: 'Push or work', drive: 'Drive', cut: 'Cut', pull: 'Pull or hook',
  glance: 'Glance', sweep: 'Sweep', loft: 'Loft or slog', leave: 'Leave', miss: 'Play and miss',
};

export const directionLabels = {
  third: 'Third', point: 'Point', cover: 'Cover', midOff: 'Mid-off / long-off', straight: 'Straight', midOn: 'Mid-on / long-on',
  midwicket: 'Midwicket', squareLeg: 'Square leg', fineLeg: 'Fine leg', behind: 'Behind the wicket',
};

export const timingLabels = { middled: 'Middled', wellTimed: 'Well timed', mistimed: 'Mistimed', edged: 'Edged' };
export const fieldingLabels = {
  catch: 'Catches', stumping: 'Stumpings', runOut: 'Run-outs', return: 'Gather and return',
  pastFielder: 'Boundary past fielder',
};

type Shot = keyof typeof shotLabels;
type Direction = keyof typeof directionLabels;
type Timing = keyof typeof timingLabels;
type FieldingAction = keyof typeof fieldingLabels;
export type FieldingDismissal = 'catch' | 'stumping' | 'runOut' | 'other';
type Counts<Key extends string> = Partial<Record<Key, number>>;

interface ShotDetail {
  shot?: Shot;
  direction?: Direction;
  timing?: Timing;
  controlled?: boolean;
  fielding?: FieldingAction;
}

interface BattingSummary {
  shots: Counts<Shot>;
  runsByShot: Counts<Shot>;
  wicketsByShot: Counts<Shot>;
  directions: Counts<Direction>;
  timing: Counts<Timing>;
  controlled: number;
  classifiedControl: number;
}

export interface FieldingSummary {
  wickets: number;
  dismissals: Counts<FieldingDismissal>;
}

export interface FirstClassDeliverySummary extends FieldingSummary {
  matches: number;
  batting: BattingSummary;
  batters: { id: Identifier; name: string; stats: BattingSummary }[];
  fielders: { id: Identifier; name: string; actions: Counts<FieldingAction> }[];
  commentary: {
    seed: number;
    innings: {
      team: string;
      deliveries: (ShotDetail & { number: number; over: string; score: string; text: string; fielder?: string; note?: string })[];
    }[];
  };
}

const shotDirections: Record<Exclude<Shot, 'leave' | 'miss'>, readonly Direction[]> = {
  defence: ['straight', 'midOff', 'midOn', 'cover', 'midwicket'],
  push: ['midOn', 'midwicket', 'cover', 'point', 'squareLeg'],
  drive: ['cover', 'midOff', 'midOn', 'straight', 'cover'],
  cut: ['point', 'third'],
  pull: ['midwicket', 'squareLeg', 'midwicket'],
  glance: ['fineLeg', 'squareLeg'],
  sweep: ['squareLeg', 'fineLeg', 'midwicket'],
  loft: ['midOn', 'midOff', 'straight', 'midwicket', 'cover'],
};

function sample(seed: number, salt: number) {
  let value = (seed ^ salt) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

function pick<T>(choices: readonly T[], value: number): T {
  return choices[Math.floor(value * choices.length)];
}

function fieldingAction(event: DeliveryEvent): FieldingAction | undefined {
  if (event.dismissal === 'caught') return 'catch';
  if (event.dismissal === 'stumped') return 'stumping';
  if (event.dismissal === 'run out') return 'runOut';
  if (event.fielderId === undefined) return;
  if (event.batRuns === 4) return 'pastFielder';
  if ((event.completedRuns ?? 0) > 0) return 'return';
}

function battingDetail(event: DeliveryEvent, batter: Player, spin: boolean, keeperCatch: boolean, seed: number): ShotDetail {
  const { extras, dismissal, batRuns = 0 } = event;
  if (extras?.wides || extras?.byes || extras?.legByes) return {};
  if (dismissal === 'lbw' || (!event.legal && batRuns === 0)) return {};
  if (dismissal === 'bowled' || dismissal === 'stumped') return { shot: 'miss', controlled: false };

  const roll = sample(seed, 1);
  const likelihood = (batter.attributes?.batting.judgement ?? batter.batting) / 100;
  if (event.kind === 'dot') {
    const leaveChance = spin ? .14 : .29;
    if (roll < leaveChance) return { shot: 'leave' };
    if (roll < leaveChance + .10 - .08 * (likelihood - .5)) return { shot: 'miss', controlled: false };
  }

  const selection = sample(seed, 2);
  let shot: Exclude<Shot, 'leave' | 'miss'>;
  if (keeperCatch) {
    shot = pick(['defence', 'drive', 'cut', 'glance'], selection);
  } else if (spin && event.kind !== 'dot' && selection < .055) {
    shot = 'sweep';
  } else if (batRuns === 6) {
    shot = pick(spin ? ['loft', 'loft', 'drive'] : ['loft', 'pull', 'loft', 'drive'], selection);
  } else if (batRuns === 4 || dismissal === 'caught') {
    shot = pick(spin ? ['drive', 'drive', 'cut', 'loft'] : ['drive', 'drive', 'cut', 'cut', 'pull', 'glance'], selection);
  } else if (event.kind === 'dot') {
    shot = pick(['defence', 'defence', 'defence', 'defence', 'defence', 'push', 'drive'], selection);
  } else {
    shot = pick(spin ? ['push', 'push', 'drive', 'cut', 'glance', 'push'] : ['push', 'push', 'push', 'drive', 'cut', 'cut', 'glance', 'pull'], selection);
  }

  const quality = sample(seed, 3);
  const timingSkill = ((batter.attributes?.batting.timing ?? batter.batting) - 50) / 100;
  const edgeChance = batRuns === 6 ? 0 : dismissal === 'caught' ? .20 : batRuns === 4 ? .09 : .045;
  // County annotations are a check on the mix of contact labels. These weights only describe completed balls.
  const mistimeChance = (batRuns >= 4 ? .025 : .035) - .035 * timingSkill;
  const timing = keeperCatch || quality < edgeChance ? 'edged'
    : quality < edgeChance + mistimeChance ? 'mistimed'
    : quality > (batRuns >= 4 ? .62 : .86) - .14 * timingSkill ? 'middled' : 'wellTimed';
  const controlled = timing !== 'edged' && timing !== 'mistimed'
    && sample(seed, 4) < (dismissal === 'caught' ? .68 : .97) + .04 * (likelihood - .5);
  const bearing = sample(seed, 5);
  const edgeDirections: readonly Direction[] = batRuns > 0 ? ['third', 'third', 'fineLeg', 'point'] : ['third', 'fineLeg', 'behind'];
  const direction = keeperCatch ? 'behind' : timing === 'edged' ? pick(edgeDirections, bearing)
    : pick(shotDirections[shot], bearing);
  return { shot, direction, timing, controlled };
}

function commentary(event: DeliveryEvent, detail: ShotDetail, fielder?: string) {
  const { shot, direction, timing, fielding } = detail;
  const extras = event.extras;
  if (!shot || extras?.wides || extras?.byes || extras?.legByes || extras?.noBalls) return event.text;
  const start = `${event.bowler} to ${event.batter}. `;
  const wicket = event.dismissal === 'caught' ? (fielder ? `Caught by ${fielder}.` : 'Caught.')
    : event.dismissal === 'stumped' ? (fielder ? `Stumped by ${fielder}.` : 'Stumped.')
    : event.dismissal === 'run out' ? (fielder ? `Run out by ${fielder}.` : 'Run out.')
    : event.dismissal ? `Out ${event.dismissal}.` : undefined;
  if (shot === 'leave') return start + 'Leaves it alone. No run.';
  if (shot === 'miss') return start + 'Beaten.' + (wicket ? ` ${wicket}` : ' No run.');
  const quality = timing ? `${timingLabels[timing]}. ` : '';
  const stroke = shotLabels[shot].split(' or ')[0];
  const location = direction === 'straight' ? ' down the ground'
    : direction === 'behind' ? ' behind the wicket'
    : direction ? ` towards ${directionLabels[direction].split(' / ')[0].toLowerCase()}` : '';
  const action = fielder && fielding === 'return' ? ` ${fielder} gathers and returns it.`
    : fielder && fielding === 'pastFielder' ? ` It beats ${fielder}.` : '';
  const outcome = wicket ?? (event.batRuns === 6 ? 'Six.' : event.batRuns === 4 ? 'Four.'
    : event.runs === 0 ? 'No run.' : event.runs === 1 ? 'One run.' : `${event.runs} runs.`);
  return start + quality + stroke + location + '.' + action + ' ' + outcome;
}

function add<Key extends string>(counts: Counts<Key>, key?: Key, amount = 1) {
  if (key !== undefined) counts[key] = (counts[key] ?? 0) + amount;
}

function emptyBatting(): BattingSummary {
  return { shots: {}, runsByShot: {}, wicketsByShot: {}, directions: {}, timing: {}, controlled: 0, classifiedControl: 0 };
}

function recordBatting(summary: BattingSummary, detail: ShotDetail, event: DeliveryEvent) {
  add(summary.shots, detail.shot);
  if (event.batRuns) {
    add(summary.runsByShot, detail.shot, event.batRuns);
    add(summary.directions, detail.direction);
  }
  if (event.kind === 'wicket') add(summary.wicketsByShot, detail.shot);
  add(summary.timing, detail.timing);
  if (detail.controlled !== undefined) {
    summary.classifiedControl++;
    if (detail.controlled) summary.controlled++;
  }
}

export function createFirstClassDeliveryAnalysis(describe?: typeof describeMatchDelivery) {
  const batting = emptyBatting();
  const batters = new Map<Identifier, FirstClassDeliverySummary['batters'][number]>();
  const fielders = new Map<Identifier, FirstClassDeliverySummary['fielders'][number]>();
  const dismissals: Counts<FieldingDismissal> = {};
  const replay: FirstClassDeliverySummary['commentary'] = { seed: 0, innings: [] };
  let matches = 0;
  let wickets = 0;

  function record(match: Readonly<MatchState>, seed: number) {
    const capture = matches++ === 0;
    if (capture) replay.seed = seed;
    const players = new Map([...match.home.players, ...match.away.players].map(player => [player.id, player]));
    const spinners = new Set([...players.values()].filter(player => /spin|orthodox|leg.break|off.break/i.test(player.style ?? '')).map(player => player.id));
    for (const innings of match.innings) {
      if (!innings.events.length) continue;
      const keeperId = innings.bowlingTeamId === match.home.id ? match.home.wicketKeeperId : match.away.wicketKeeperId;
      const deliveries: FirstClassDeliverySummary['commentary']['innings'][number]['deliveries'] = [];
      for (const event of innings.events) {
        const batter = players.get(event.batterId)!;
        const fielding = fieldingAction(event);
        const chanceSeed = seed ^ Math.imul(event.inningsIndex + 1, 0x485cc529) ^ Math.imul(event.number, 0x4b1d5e91);
        const detail = battingDetail(event, batter, spinners.has(event.bowlerId),
          fielding === 'catch' && keeperId !== undefined && event.fielderId === keeperId, chanceSeed);
        if (fielding) detail.fielding = fielding;
        let batterStats = batters.get(batter.id);
        if (!batterStats) {
          batterStats = { id: batter.id, name: batter.name, stats: emptyBatting() };
          batters.set(batter.id, batterStats);
        }
        if (event.legal) {
          recordBatting(batting, detail, event);
          recordBatting(batterStats.stats, detail, event);
        }
        if (event.kind === 'wicket') {
          wickets++;
          add(dismissals, fielding === 'catch' || fielding === 'stumping' || fielding === 'runOut' ? fielding : 'other');
        }
        const fielder = event.fielderId === undefined ? undefined : players.get(event.fielderId);
        if (fielding && fielder) {
          let fieldingStats = fielders.get(fielder.id);
          if (!fieldingStats) {
            fieldingStats = { id: fielder.id, name: fielder.name, actions: {} };
            fielders.set(fielder.id, fieldingStats);
          }
          add(fieldingStats.actions, fielding);
        }
        if (capture) {
          const presentation = describe?.(match, innings, event, { shot: detail });
          deliveries.push({
            ...detail, number: event.number, over: event.over, score: `${event.score}/${event.wickets}`,
            fielder: fielder?.name, text: presentation?.text ?? commentary(event, detail, fielder?.name),
            note: presentation?.note,
          });
        }
      }
      if (capture) replay.innings.push({ team: innings.teamName, deliveries });
    }
  }

  return {
    record,
    result: (): FirstClassDeliverySummary => ({
      matches, wickets, dismissals, batting, batters: [...batters.values()], fielders: [...fielders.values()], commentary: replay,
    }),
  };
}
