import type { MatchState } from '../../match-engine/src/engine';
import type { PracticeFormat } from './delivery-innings';

export type AuditCounts = Record<string, [number, number]>;

interface AuditDelivery {
  legal: boolean;
  runs: number;
  batRuns?: number;
  kind: string;
}

function tally(counts: AuditCounts, key: string, total: number, count: number) {
  const entry = counts[key] ??= [0, 0];
  entry[0] += total;
  entry[1] += count;
}

export function mergeAuditCounts(target: AuditCounts, source?: AuditCounts) {
  for (const [key, [total, count]] of Object.entries(source ?? {})) tally(target, key, total, count);
  return target;
}

export function limitedObservations(events: readonly AuditDelivery[], format: PracticeFormat, target?: number): AuditCounts {
  const counts: AuditCounts = {};
  const [powerplay, death, checkpoint] = format === 'T20' ? [36, 90, 102] : [60, 240, 240];
  let balls = 0;
  let runs = 0;
  let wickets = 0;
  let chaseGroup: string | undefined;
  let recoveryGroup: string | undefined;
  for (const event of events) {
    const phase = balls < powerplay ? 'opening' : balls < death ? 'middle' : 'finish';
    const legal = Number(event.legal);
    const wicket = Number(event.kind === 'wicket');
    if (event.legal) tally(counts, `${phase}.singles`, Number(event.batRuns === 1), 1);
    if (recoveryGroup && phase === 'middle') {
      tally(counts, `recovery.${recoveryGroup}.runs`, event.runs, legal);
      tally(counts, `recovery.${recoveryGroup}.wickets`, wicket, legal);
    }
    balls += legal;
    runs += event.runs;
    wickets += wicket;
    if (target === undefined && event.legal && balls === powerplay && wickets < 10) {
      recoveryGroup = wickets >= 2 ? 'early-losses' : 'steady';
    }
    if (target !== undefined && event.legal && balls === checkpoint && runs < target && wickets < 10) {
      const rate = (target - runs) / (format === 'T20' ? 3 : 10);
      const [low, high] = format === 'T20' ? [8, 12] : [6, 8];
      const pressure = rate < low ? 'low' : rate < high ? 'middle' : 'high';
      const batting = wickets <= 3 ? '7–10' : wickets <= 6 ? '4–6' : '1–3';
      chaseGroup = `chase.${pressure}.${batting}`;
    }
  }
  if (chaseGroup && target !== undefined) tally(counts, chaseGroup, Number(runs >= target), 1);
  return counts;
}

export function redBallObservations(match: Readonly<MatchState>, counts: AuditCounts) {
  let matchBalls = 0;
  const innings = match.innings.filter(frame => frame.events.length);
  const [first, second, , fourth] = innings;
  if (first && second) tally(counts, 'lead', Math.abs(first.runs - second.runs), 1);
  for (const [index, frame] of innings.entries()) {
    if (index === 3 && fourth) {
      const target = 1 + innings.slice(0, 3).reduce((total, item) => total + (item.teamId === fourth.teamId ? -item.runs : item.runs), 0);
      const close = target <= 200 ? 'close' : 'distant';
      const days = match.format === 'FC' ? 4 : 5;
      const time = days * 540 - matchBalls <= 360 ? 'late' : 'early';
      tally(counts, `fourth.${close}.${time}.win`, Number(match.result?.type === 'wickets'), 1);
      tally(counts, `fourth.${close}.${time}.draw`, Number(match.result?.type === 'draw'), 1);
    }
    let balls = 0;
    let wickets = 0;
    for (const event of frame.events) {
      const legal = Number(event.legal);
      const wicket = Number(event.kind === 'wicket');
      const age = balls < 120 ? 'first20' : balls < 480 ? 'next60' : 'past80';
      const progress = matchBalls < 540 ? 'first90' : matchBalls < 1620 ? 'next180' : 'past270';
      for (const phase of [`age.${age}`, `progress.${progress}`]) {
        tally(counts, `${phase}.runs`, event.runs, legal);
        tally(counts, `${phase}.wickets`, wicket, legal);
      }
      if (wickets >= 7) {
        tally(counts, 'tail.runs', event.runs, legal);
        tally(counts, 'tail.wickets', wicket, legal);
      }
      balls += legal;
      matchBalls += legal;
      wickets += wicket;
    }
  }
}
