import auditArchive from './realism-benchmark.json';
import { summarizeSamples, type InningsSample } from './delivery-distribution';
import { benchmarkFormats, type TargetGroup } from './innings-benchmark';
import type { InningsPhase, PracticeFormat } from './delivery-innings';
import type { RedBallFormat, RedBallSample } from './red-ball-calibration';
import { mergeAuditCounts, type AuditCounts } from './realism-observations';

export type AuditFormat = PracticeFormat | RedBallFormat;
export type BenchmarkPeriod = 'all' | 'recent' | 'training' | 'holdout';
export interface AuditSeries {
  label: string;
  samples: InningsSample[];
  counts: AuditCounts;
}

interface AuditMetric {
  key: string;
  label: string;
  unit: 'runs' | 'wickets' | 'perOver' | 'per100' | 'percent';
}
export const auditEngineVersion = 'v2';
export const auditBenchmarkVersion = auditArchive.version;
const seasonsByFormat = auditArchive.formats as unknown as Record<AuditFormat, Record<string, Record<string, AuditCounts>>>;

export function benchmarkObservations(format: AuditFormat, period: BenchmarkPeriod, situation: 'first' | 'match' | TargetGroup) {
  const counts: AuditCounts = {};
  const split = format === 'T20' || format === 'ODI' ? benchmarkFormats[format].split : format === 'FC' ? '2025' : '2024';
  for (const [year, season] of Object.entries(seasonsByFormat[format])) {
    if ((period === 'recent' && year < '2018') || (period === 'training' && year >= split) || (period === 'holdout' && year < split)) continue;
    if (situation === 'all') {
      for (const group of ['low', 'middle', 'high']) mergeAuditCounts(counts, season[group]);
    } else mergeAuditCounts(counts, season[situation]);
  }
  return counts;
}

const phaseKeys = ['opening', 'middle', 'finish'] as const;
const phaseNames = ['Powerplay', 'Middle overs', 'Final overs'] as const;

function scoreSeries(label: string, samples: readonly InningsSample[], observations: AuditCounts | undefined): AuditSeries {
  const scores = samples.map(({ runs, wickets }) => ({ runs, wickets }));
  return { label, samples: scores, counts: {
    ...observations,
    runs: [scores.reduce((sum, sample) => sum + sample.runs, 0), scores.length],
    wickets: [scores.reduce((sum, sample) => sum + sample.wickets, 0), scores.length],
  } };
}

export function limitedAuditSeries(label: string, samples: InningsSample[], phases: InningsPhase[], observations?: AuditCounts, wins?: number) {
  const series = scoreSeries(label, samples, observations);
  phaseKeys.forEach((key, index) => {
    const phase = phases[index];
    series.counts[key + '.runs'] = [phase.runs, phase.balls];
    series.counts[key + '.wickets'] = [phase.wickets, phase.balls];
    series.counts[key + '.dots'] = [phase.dots, phase.balls];
    series.counts[key + '.boundaries'] = [phase.fours + phase.sixes, phase.balls];
  });
  if (wins !== undefined) series.counts.chaseWins = [wins, samples.length];
  return series;
}

export function redBallAuditSeries(label: string, matches: RedBallSample[], observations?: AuditCounts) {
  const series = scoreSeries(label, matches.flatMap(match => match.innings), observations);
  series.counts.draws = [matches.filter(match => match.outcome === 'draw').length, matches.length];
  return series;
}

function battingMetrics(key: string, label: string): AuditMetric[] {
  return [
    { key: key + '.runs', label: label + ' · runs per over', unit: 'perOver' },
    { key: key + '.wickets', label: label + ' · wickets per 100 legal balls', unit: 'per100' },
  ];
}

export function auditMetrics(format: AuditFormat, chase: boolean): AuditMetric[] {
  const metrics: AuditMetric[] = [
    { key: 'runs', label: 'Average innings score', unit: 'runs' },
    { key: 'wickets', label: 'Average wickets lost', unit: 'wickets' },
  ];
  if (format === 'T20' || format === 'ODI') {
    phaseKeys.forEach((key, index) => {
      const name = phaseNames[index];
      metrics.push(...battingMetrics(key, name),
        { key: key + '.dots', label: name + ' · dot balls', unit: 'percent' },
        { key: key + '.boundaries', label: name + ' · boundaries per 100 legal balls', unit: 'per100' },
        { key: key + '.singles', label: name + ' · singles off the bat', unit: 'percent' });
    });
    if (chase) {
      metrics.push({ key: 'chaseWins', label: 'All chases won', unit: 'percent' });
      const rates = format === 'T20' ? ['under 8', '8 to under 12', '12 or more'] : ['under 6', '6 to under 8', '8 or more'];
      for (const [index, pressure] of ['low', 'middle', 'high'].entries()) {
        for (const wickets of ['7–10', '4–6', '1–3']) metrics.push({
          key: 'chase.' + pressure + '.' + wickets,
          label: 'Chase wins · ' + rates[index] + ' required per over · ' + wickets + ' wickets in hand',
          unit: 'percent',
        });
      }
    } else {
      metrics.push(...battingMetrics('recovery.steady', 'Middle overs after 0–1 powerplay wickets'),
        ...battingMetrics('recovery.early-losses', 'Middle overs after 2+ powerplay wickets'));
    }
  } else {
    metrics.push({ key: 'draws', label: 'Matches drawn', unit: 'percent' },
      { key: 'lead', label: 'Average first-innings lead', unit: 'runs' },
      ...battingMetrics('age.first20', 'Innings overs 1–20'),
      ...battingMetrics('age.next60', 'Innings overs 21–80'),
      ...battingMetrics('age.past80', 'Innings overs 81+'),
      ...battingMetrics('progress.first90', 'Match overs 1–90'),
      ...battingMetrics('progress.next180', 'Match overs 91–270'),
      ...battingMetrics('progress.past270', 'Match overs 271+'),
      ...battingMetrics('tail', 'With seven wickets down'));
    for (const close of ['close', 'distant']) {
      for (const time of ['early', 'late']) {
        const start = (close === 'close' ? 'Target ≤200' : 'Target >200') + (time === 'early' ? ', over 60 nominal overs left' : ', up to 60 nominal overs left');
        metrics.push({ key: 'fourth.' + close + '.' + time + '.win', label: start + ' · chase wins', unit: 'percent' },
          { key: 'fourth.' + close + '.' + time + '.draw', label: start + ' · draws', unit: 'percent' });
      }
    }
  }
  return metrics;
}

const scale = { runs: 1, wickets: 1, perOver: 6, per100: 100, percent: 100 };
const opportunityFloor = 30;

export function metricValue(metric: AuditMetric, measure?: [number, number]) {
  return measure && measure[1] > 0 ? measure[0] / measure[1] * scale[metric.unit] : undefined;
}

export function metricDisplay(metric: AuditMetric, measure?: [number, number]) {
  const value = metricValue(metric, measure);
  return value === undefined ? '—' : value.toFixed(metric.unit === 'wickets' || metric.unit === 'perOver' ? 2 : 1) + (metric.unit === 'percent' ? '%' : '');
}

export function auditGap(metric: AuditMetric, reference?: [number, number], latest?: [number, number]) {
  if (!reference || !latest || Math.min(reference[1], latest[1]) < opportunityFloor) return undefined;
  const real = metricValue(metric, reference)!;
  const observed = metricValue(metric, latest)!;
  const floor = { runs: 25, wickets: 1, perOver: 1, per100: 2, percent: 10 }[metric.unit];
  return Math.abs(observed - real) / Math.max(real, floor);
}

export function auditChartSeries({ label, samples }: AuditSeries) {
  return { label, samples, wicketCounts: summarizeSamples(samples, [1, 0]).wicketCounts };
}

