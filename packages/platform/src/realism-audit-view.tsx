import { useMemo, useState } from 'react';
import { DistributionCharts } from './delivery-distribution-charts';
import { auditBenchmarkVersion, auditChartSeries, auditEngineVersion, auditGap, auditMetrics, metricDisplay, metricValue,
  type AuditFormat, type AuditSeries, type BenchmarkPeriod } from './realism-audit';
import type { TargetGroup } from './innings-benchmark';

export interface AuditContext {
  period: BenchmarkPeriod;
  situation: 'first' | 'match' | TargetGroup;
  pairing: string;
  fixture: string;
}

export interface AuditSnapshot<Request> {
  request: Request;
  context: AuditContext;
  engineVersion: string;
  benchmarkVersion: string;
  model: 'before' | 'after';
  series: AuditSeries;
}

export function captureAudit<Request>(request: Request, context: AuditContext, model: 'before' | 'after', series: AuditSeries): AuditSnapshot<Request> {
  return { request, context, model, series, engineVersion: auditEngineVersion, benchmarkVersion: auditBenchmarkVersion };
}

interface BatchInput {
  count: number;
  seed: number;
}

function loadPin<Request extends BatchInput>(key: string): AuditSnapshot<Request> | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const pin = JSON.parse(raw) as AuditSnapshot<Request>;
    if (pin.engineVersion === auditEngineVersion && pin.benchmarkVersion === auditBenchmarkVersion &&
        pin.context?.pairing && ['all', 'recent', 'training', 'holdout'].includes(pin.context.period) &&
        ['first', 'match', 'all', 'low', 'middle', 'high'].includes(pin.context.situation) && Number.isSafeInteger(pin.request?.seed) &&
        pin.request.seed >= 1 && pin.request.seed <= 0xffffffff && Number.isSafeInteger(pin.request?.count) &&
        pin.request.count >= 1 && pin.request.count <= 2000 &&
        (pin.model === 'before' || pin.model === 'after') &&
        pin.series?.samples?.length && pin.series.counts) return pin;
  } catch {
    // The audit works without browser storage.
  }
}

function resultLabel<Request extends BatchInput>({ request, context, engineVersion }: AuditSnapshot<Request>, unit: string) {
  return context.fixture + ' · ' + request.count.toLocaleString() + ' ' + unit + ' · seed ' + request.seed + ' · engine ' + engineVersion;
}

export function RealismAuditView<Request extends BatchInput>({ format, reference, context, chase, runs, running, repeat }: {
  format: AuditFormat;
  reference: AuditSeries;
  context: AuditContext;
  chase?: boolean;
  runs?: { latest: AuditSnapshot<Request>; engine: AuditSnapshot<Request>; repeated: boolean };
  running: boolean;
  repeat: (snapshot: AuditSnapshot<Request>) => void;
}) {
  const storageKey = 'creasecraft:dev-realism-audit:1:' + format;
  const [pinned, setPinned] = useState(() => loadPin<Request>(storageKey));
  const [storageError, setStorageError] = useState(false);
  const matchesReference = (snapshot?: AuditSnapshot<Request>) =>
    snapshot?.context.period === context.period && snapshot.context.situation === context.situation;
  const latest = runs && matchesReference(runs.latest) ? runs.latest : undefined;
  const matchingPin = pinned && matchesReference(pinned) &&
    (!latest || pinned.context.pairing === latest.context.pairing) ? pinned : undefined;
  const unit = format === 'TEST' || format === 'FC' ? 'matches' : 'innings';
  const series = useMemo(() => [
    reference,
    ...(matchingPin ? [{ ...matchingPin.series, label: 'Pinned baseline' }] : []),
    ...(latest ? [{ ...latest.series, label: 'Latest run' }] : []),
  ], [reference, matchingPin, latest]);
  const charts = useMemo(() => series.filter(item => item.samples.length).map(auditChartSeries), [series]);
  const metrics = auditMetrics(format, Boolean(chase));
  const ranked = metrics.flatMap(metric => {
    const gap = auditGap(metric, reference.counts[metric.key], latest?.series.counts[metric.key]);
    return gap === undefined ? [] : [{ metric, gap }];
  }).sort((a, b) => b.gap - a.gap).slice(0, 5);
  const exactRepeat = runs?.repeated && !running && matchingPin && latest && matchingPin.model === latest.model &&
    JSON.stringify(matchingPin.request) === JSON.stringify(latest.request) &&
    JSON.stringify(matchingPin.series.counts) === JSON.stringify(latest.series.counts) &&
    JSON.stringify(matchingPin.series.samples) === JSON.stringify(latest.series.samples);

  function pin(snapshot: AuditSnapshot<Request>) {
    setPinned(snapshot);
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  return <details className="delivery-batch-tuning" open>
    <summary>Four-format realism audit</summary>
    <p>{reference.label} · benchmark {auditBenchmarkVersion}. Compare the match situations below using the settings and run button above.</p>
    {chase && <p className="subtle">Chase groups use the score immediately after {format === 'T20' ? '17' : '40'} overs. Teams that finished before that point are included only in the overall chase result.</p>}
    {(format === 'FC' || format === 'TEST') && <p className="subtle">Innings overs approximate ball age. Match overs measure play completed. Nominal overs left use a 90-over day and the recorded balls bowled, so they approximate the time available for the chase.</p>}
    {latest && <p>Latest run · {resultLabel(latest, unit)}</p>}
    {pinned && <p>Pinned baseline · {resultLabel(pinned, unit)}</p>}
    {pinned && !matchingPin && <p className="production-note">The pinned run uses a different benchmark or setup. Repeat it to compare the same conditions.</p>}
    {exactRepeat && <p role="status">The latest run reproduces the pinned scores, wickets and audit measures.</p>}
    {storageError && <p role="status">This browser could only keep the pinned run until the lab closes.</p>}
    <div className="actions">
      {latest && <button type="button" className="secondary" disabled={running} onClick={() => pin(latest)}>Pin latest run</button>}
      {latest && runs && latest.model === 'after' && <button type="button" className="secondary" disabled={running} onClick={() => pin(runs.engine)}>Pin engine baseline</button>}
      {pinned && <button type="button" className="secondary" disabled={running} onClick={() => repeat(pinned)}>Repeat pinned run</button>}
    </div>
    {charts.length > 1 && <DistributionCharts series={charts} target={null} />}
    {ranked.length > 0 && <>
      <h3>Largest gaps in the latest run</h3>
      <ol>{ranked.map(({ metric }) => <li key={metric.key}>{metric.label} · {metricDisplay(metric, latest?.series.counts[metric.key])} simulated, {metricDisplay(metric, reference.counts[metric.key])} recorded</li>)}</ol>
      <p className="subtle">Ranked by the size of each gap relative to the benchmark. Rows with fewer than 30 observations on either side are excluded from the ranking.</p>
    </>}
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <caption>Audit measures and sample sizes</caption>
        <thead><tr>
          <th scope="col">Measure</th>
          {series.map(item => <th scope="col" key={item.label}>{item.label}</th>)}
          {matchingPin && latest && <th scope="col">Gap change</th>}
        </tr></thead>
        <tbody>{metrics.map(metric => {
          const real = metricValue(metric, reference.counts[metric.key]);
          const before = metricValue(metric, matchingPin?.series.counts[metric.key]);
          const after = metricValue(metric, latest?.series.counts[metric.key]);
          const gap = real === undefined || before === undefined || after === undefined ||
            [reference, matchingPin?.series, latest?.series].some(item => (item?.counts[metric.key]?.[1] ?? 0) < 30)
            ? undefined : Math.abs(after - real) - Math.abs(before - real);
          return <tr key={metric.key}><th scope="row">{metric.label}</th>
            {series.map(item => {
              const measure = item.counts[metric.key];
              return <td key={item.label}>{metricDisplay(metric, measure)}{measure?.[1] ? <small> · n={measure[1].toLocaleString()}{measure[1] < 30 && ' (small sample)'}</small> : null}</td>;
            })}
            {matchingPin && latest && <td>{gap === undefined ? '—' : Math.abs(gap) < .01 ? 'No material change'
              : Math.abs(gap).toFixed(2) + (gap < 0 ? ' closer' : ' farther') + (metric.unit === 'percent' ? ' (pp)' : '')}</td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </details>;
}

