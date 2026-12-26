import tests from './test-benchmark.json';
import county from './county-benchmark.json';
import testFielding from './test-fielding-benchmark.json';
import countyFielding from './county-fielding-benchmark.json';
import testExtras from './test-extras-benchmark.json';
import countyExtras from './county-extras-benchmark.json';
import type { DeliveryExtras, ResultType } from '../../match-engine/src/engine';
import { extraRunsFromSizes, sumExtraRuns } from './extras-calibration';
import type { RedBallFormat, RedBallSample } from './red-ball-calibration';
import { sumBowlerDismissals, type BowlerDismissalCounts } from './bowler-dismissals';

type MatchRecord = [ResultType, [number, number, number, boolean][]];

export interface RedBallBenchmark {
  label: string;
  matches: RedBallSample[];
  runOuts: number;
  dismissals: BowlerDismissalCounts;
  extras: DeliveryExtras;
  extraBalls: number;
}

function buildBenchmarks(format: RedBallFormat, archive: typeof tests | typeof county) {
  const seasons = archive.seasons as unknown as Record<string, MatchRecord[]>;
  const years = Object.keys(seasons).sort();
  const name = format === 'TEST' ? 'Tests' : 'County Championship';
  const split = format === 'TEST' ? '2024' : '2025';
  const fielding: Record<string, { runOut?: number; catch?: number; bowled?: number; lbw?: number; stumping?: number }> =
    format === 'TEST' ? testFielding : countyFielding;
  const extraSeasons: Record<string, { balls: number; sizes: number[][] }> = format === 'TEST' ? testExtras : countyExtras;
  const all: Record<string, RedBallBenchmark> = {};
  function add(key: string, selected: string[], suffix = '') {
    const label = `${name} ${selected[0]}–${selected.at(-1)}${suffix}`;
    const matches = selected.flatMap(year => seasons[year].map(([outcome, innings]) => ({
      outcome,
      innings: innings.map(([runs, wickets, balls, declared]) => ({ runs, wickets, balls, declared })),
    })));
    const dismissals = sumBowlerDismissals(selected.map(year => {
      const counts = fielding[year];
      return { dismissals: { caught: counts?.catch ?? 0, bowled: counts?.bowled ?? 0, lbw: counts?.lbw ?? 0, stumped: counts?.stumping ?? 0 } };
    }));
    const recordedExtras = selected.map(year => extraSeasons[year]);
    const extras = sumExtraRuns(recordedExtras.map(season => ({ extras: extraRunsFromSizes(season.sizes) })));
    const extraBalls = recordedExtras.reduce((total, season) => total + season.balls, 0);
    all[key] = {
      label, matches, dismissals, extras, extraBalls,
      runOuts: selected.reduce((total, year) => total + (fielding[year]?.runOut ?? 0), 0),
    };
  }
  if (format === 'TEST') add('recent', years.filter(year => year >= '2018'));
  add('all', years);
  add('training', years.filter(year => year < split), format === 'FC' ? ' (calibration)' : '');
  add('holdout', years.filter(year => year >= split), format === 'FC' ? ' (validation)' : '');
  return { all, initial: format === 'TEST' ? 'recent' : 'all', sourceUrl: archive.sourceUrl, licenseUrl: archive.licenseUrl };
}

export const redBallBenchmarks = {
  TEST: buildBenchmarks('TEST', tests),
  FC: buildBenchmarks('FC', county),
};
