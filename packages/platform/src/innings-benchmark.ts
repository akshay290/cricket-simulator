import t20 from './t20-benchmark.json';
import odi from './odi-benchmark.json';
import type { InningsSample } from './delivery-distribution';
import type { InningsPhase, PracticeFormat } from './delivery-innings';
import { readExtraRuns } from './extras-calibration';

interface BenchmarkArchive {
  sourceUrl: string;
  licenseUrl: string;
  phaseColumns: string[];
  seasons: Record<string, {
    innings: number[][]; phases: number[][]; chases: number[][]; chaseFrames: number[][][]; runOuts: number[][];
    dismissals: number[][][];
    extras: number[][][];
  }>;
}

export type TargetGroup = 'all' | 'low' | 'middle' | 'high';

function readDismissals([caught, bowled, lbw, stumped]: number[]) {
  return { caught, bowled, lbw, stumped };
}

export const benchmarkFormats = {
  T20: { archive: t20 as BenchmarkArchive, name: 'IPL', split: '2026', low: 170, high: 200 },
  ODI: { archive: odi as BenchmarkArchive, name: 'Men’s ODI', split: '2024', low: 250, high: 300 },
};

export function groupsFor(format: PracticeFormat): Record<TargetGroup, { label: string; low: number; high: number }> {
  const { low, high } = benchmarkFormats[format];
  return {
    all: { label: 'All recorded targets', low: 1, high: Infinity },
    low: { label: `Under ${low}`, low: 1, high: low - 1 },
    middle: { label: `${low}–${high - 1}`, low, high: high - 1 },
    high: { label: `${high} or more`, low: high, high: Infinity },
  };
}

function combine(format: PracticeFormat, label: string, years: string[], chase: boolean, targetGroup: TargetGroup) {
  const { seasons, phaseColumns } = benchmarkFormats[format].archive;
  const { low, high } = groupsFor(format)[targetGroup];
  const chases = chase ? years.flatMap(year => seasons[year].chases.map((record, index) => ({
    record, phases: seasons[year].chaseFrames[index], runOuts: seasons[year].runOuts[index][1],
    dismissals: readDismissals(seasons[year].dismissals[index][1]),
    extras: readExtraRuns(seasons[year].extras[index][1]),
  }))).filter(({ record }) => record[2] >= low && record[2] <= high) : [];
  const samples: InningsSample[] = chase
    ? chases.map(({ record: [runs, wickets], runOuts, dismissals, extras }) => ({ runs, wickets, runOuts, dismissals, extras }))
    : years.flatMap(year => seasons[year].innings.map(([runs, wickets], index) => ({
      runs, wickets, runOuts: seasons[year].runOuts[index][0], dismissals: readDismissals(seasons[year].dismissals[index][0]),
      extras: readExtraRuns(seasons[year].extras[index][0]),
    })));
  const phases: InningsPhase[] = [0, 1, 2].map(phase => {
    const [balls, runs, wickets, dots, fours, sixes] = phaseColumns.map((_, column) =>
      chase ? chases.reduce((total, item) => total + item.phases[phase][column], 0)
        : years.reduce((total, year) => total + seasons[year].phases[phase][column], 0));
    return { balls, runs, wickets, dots, fours, sixes };
  });
  return { label, samples, phases, chaseTargets: chase ? chases.map(({ record }) => record[2]) : undefined };
}

export function benchmarksFor(format: PracticeFormat, chase: boolean, targetGroup: TargetGroup = 'all') {
  const { name, archive, split } = benchmarkFormats[format];
  const years = Object.keys(archive.seasons).sort();
  const training = years.filter(year => year < split);
  const holdout = years.filter(year => year >= split);
  const label = (selected: string[]) => name + ' ' + (selected.length === 1 ? selected[0] : `${selected[0]}–${selected.at(-1)}`);
  return {
    all: combine(format, label(years), years, chase, targetGroup),
    training: combine(format, `${label(training)} (calibration)`, training, chase, targetGroup),
    holdout: combine(format, `${label(holdout)} (validation)`, holdout, chase, targetGroup),
  };
}

export type InningsBenchmark = ReturnType<typeof combine>;
