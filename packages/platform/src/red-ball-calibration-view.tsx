import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DistributionCharts } from './delivery-distribution-charts';
import { FirstClassDeliveryView } from './first-class-delivery-view';
import { formatDismissalShare, scoreDistributionGap, summarizeSamples, wicketDistributionGap } from './delivery-distribution';
import { bowlerDismissalKeys, bowlerDismissalLabels, sumBowlerDismissals } from './bowler-dismissals';
import { extraKeys, extraLabels, formatExtrasRate, sumExtraRuns } from './extras-calibration';
import { redBallBenchmarks, type RedBallBenchmark } from './red-ball-benchmark';
import { benchmarkObservations, redBallAuditSeries, type BenchmarkPeriod } from './realism-audit';
import { captureAudit, RealismAuditView, type AuditContext, type AuditSnapshot } from './realism-audit-view';
import { auditedFirstClass, auditedTest, calibratedFirstClass, calibratedTest, firstClassBeforeExtrasTuning, testBeforeExtrasTuning,
  firstClassBeforeDismissalTuning, testBeforeDismissalTuning,
  firstClassBeforeRunOutTuning, testBeforeRunOutTuning,
  previousFirstClassCalibration, previousTestCalibration, controlsForRedBall, validRedBallCalibration,
  type RedBallBatchMessage, type RedBallBatchRequest, type RedBallBatchResult, type RedBallSample, type RedBallSetup } from './red-ball-calibration';

const rate = (value: number) => `${(100 * value).toFixed(1)}%`;
const number = (value: number) => value.toLocaleString('en-GB');
const fieldValue = (value: number) => Number.isNaN(value) ? '' : value;

function RedBallResults({ reference, result, baselineLabel, innings, band, setup }: {
  reference: RedBallBenchmark; result?: RedBallBatchResult; baselineLabel: string; innings: number;
  band: [number, number] | null; setup: RedBallSetup;
}) {
  const items = useMemo(() => {
    const groups = [{ label: reference.label, matches: reference.matches }];
    if (result) groups.push({ label: baselineLabel, matches: result.before });
    if (result?.after) groups.push({ label: 'Lab setup', matches: result.after });
    return groups.map((group, index) => {
      const all = group.matches.flatMap(match => match.innings);
      const samples = innings === 0 ? all : group.matches.flatMap(match => match.innings[innings - 1] ?? []);
      const totalBalls = all.reduce((total, frame) => total + frame.balls, 0);
      const sampleBalls = samples.reduce((total, frame) => total + frame.balls, 0);
      const share = (predicate: (match: RedBallSample) => boolean) => rate(group.matches.filter(predicate).length / group.matches.length);
      return {
        ...group, samples, stats: samples.length ? summarizeSamples(samples, band ?? [1, 0]) : undefined,
        draws: share(match => match.outcome === 'draw'), homeWins: share(match => match.winner === setup.home.id),
        awayWins: share(match => match.winner === setup.away.id), ties: share(match => match.outcome === 'tie'),
        overs: (totalBalls / 6 / group.matches.length).toFixed(1),
        declarations: samples.length ? rate(samples.filter(frame => frame.declared).length / samples.length) : '—',
        allWickets: all.reduce((total, frame) => total + frame.wickets, 0),
        runOuts: index ? all.reduce((total, frame) => total + (frame.runOuts ?? 0), 0) : reference.runOuts,
        dismissals: index ? sumBowlerDismissals(all) : reference.dismissals,
        extras: index ? sumExtraRuns(all) : reference.extras,
        extraBalls: index ? totalBalls : reference.extraBalls,
        scoringRate: sampleBalls ? (6 * samples.reduce((total, frame) => total + frame.runs, 0) / sampleBalls).toFixed(2) : '—',
      };
    });
  }, [reference, result, baselineLabel, innings, band, setup.home.id, setup.away.id]);
  const real = items[0];
  const rows: [string, (item: typeof real, index: number) => string][] = [
    ['Matches', item => number(item.matches.length)],
    ['Drawn', item => item.draws],
    ['Tied', item => item.ties],
    [`${setup.home.name} wins`, (item, index) => index ? item.homeWins : '—'],
    [`${setup.away.name} wins`, (item, index) => index ? item.awayWins : '—'],
    ['Average overs per match', item => item.overs],
    ['Innings in comparison', item => number(item.samples.length)],
    ['Average score', item => item.stats?.averageRuns.toFixed(1) ?? '—'],
    ['Average wickets lost', item => item.stats?.averageWickets.toFixed(2) ?? '—'],
    ...bowlerDismissalKeys.map((method): [string, (item: typeof real) => string] => [
      `${bowlerDismissalLabels[method]} (% of wickets across all innings)`,
      item => formatDismissalShare(item.dismissals[method], item.allWickets),
    ]),
    ['Run-outs (% of wickets across all innings)', item => formatDismissalShare(item.runOuts, item.allWickets)],
    ...extraKeys.map((key): [string, (item: typeof real) => string] => [
      `${extraLabels[key]} (per 100 legal balls across all innings)`,
      item => formatExtrasRate(item.extras[key], item.extraBalls),
    ]),
    ['Middle 80% of scores', item => item.stats?.centralRange.map(Math.round).join('–') ?? '—'],
    ['Runs per over', item => item.scoringRate],
    ['10 wickets lost', item => item.stats ? rate(item.stats.wicketCounts[10] / item.samples.length) : '—'],
    ['Declared', item => item.declarations],
  ];
  if (band) rows.push(['In target range', item => item.stats ? rate(item.stats.inBand) : '—']);
  if (result) rows.push(
    ['Score distribution gap', (item, index) => index && item.stats && real.stats ? rate(scoreDistributionGap(item.samples, real.samples)) : '—'],
    ['Wicket distribution gap', (item, index) => index && item.stats && real.stats ? rate(wicketDistributionGap(item.stats.wicketCounts, real.stats.wicketCounts)) : '—'],
  );
  return <div className="delivery-batch-results">
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Result</th>{items.map(item => <th scope="col" key={item.label}>{item.label}</th>)}</tr></thead>
        <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>
          {items.map((item, index) => <td key={item.label}>{value(item, index)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <DistributionCharts target={band} series={items.flatMap(item => item.stats ? [{
      label: item.label, samples: item.samples, wicketCounts: item.stats.wicketCounts,
    }] : [])} />
  </div>;
}

export function RedBallCalibrationView({ setup }: { setup: RedBallSetup }) {
  const isTest = setup.format === 'TEST';
  const title = isTest ? 'Test' : 'First-class';
  const unit = isTest ? 'Tests' : 'matches';
  const preset = isTest ? auditedTest : auditedFirstClass;
  const previousPreset = isTest ? testBeforeExtrasTuning : firstClassBeforeExtrasTuning;
  const previousLabel = `Previous ${title} preset`;
  const earlierPreset = isTest ? previousTestCalibration : previousFirstClassCalibration;
  const earlierLabel = `Earlier ${title} preset`;
  const benchmarks = redBallBenchmarks[setup.format];
  const [count, setCount] = useState(1000);
  const [seed, setSeed] = useState(74957);
  const [candidate, setCandidate] = useState(true);
  const [calibration, setCalibration] = useState(preset);
  const [benchmark, setBenchmark] = useState(benchmarks.initial);
  const [baseline, setBaseline] = useState<'beforeAudit' | 'previous' | 'preDismissal' | 'preRunOut' | 'earlier' | 'game'>('beforeAudit');
  const [innings, setInnings] = useState(0);
  const [[low, high], setBand] = useState(() => summarizeSamples(
    benchmarks.all[benchmarks.initial].matches.flatMap(match => match.innings), [0, 0],
  ).centralRange.map(Math.round));
  const [completed, setCompleted] = useState<number>();
  const [result, setResult] = useState<{
    key: string; value: RedBallBatchResult; request: RedBallBatchRequest; audit: AuditContext; model?: 'before' | 'after';
  }>();
  const [error, setError] = useState('');
  const worker = useRef<Worker | undefined>(undefined);
  const baselines = {
    beforeAudit: { label: 'Previous lab preset', preset: isTest ? calibratedTest : calibratedFirstClass },
    previous: { label: previousLabel, preset: previousPreset },
    preDismissal: { label: 'Before dismissal tuning', preset: isTest ? testBeforeDismissalTuning : firstClassBeforeDismissalTuning },
    preRunOut: { label: 'Before run-out tuning', preset: isTest ? testBeforeRunOutTuning : firstClassBeforeRunOutTuning },
    earlier: { label: earlierLabel, preset: earlierPreset },
    game: { label: 'Default v2 engine', preset: undefined },
  };
  const { label: baselineLabel, preset: baselinePreset } = baselines[baseline];
  const request: RedBallBatchRequest = { setup, count, seed,
    baseline: baselinePreset, calibration: candidate ? calibration : undefined, audit: true };
  const key = JSON.stringify(request);
  const running = completed !== undefined;
  const validSeed = Number.isSafeInteger(seed) && seed >= 1 && seed <= 0xffffffff;
  const validSetup = !candidate || validRedBallCalibration(setup.format, calibration);
  const band: [number, number] | null = Number.isInteger(low) && Number.isInteger(high) && low >= 0 && high >= low && high <= 1500
    ? [low, high] : null;
  const auditContext: AuditContext = {
    period: benchmark as BenchmarkPeriod,
    situation: 'match',
    pairing: JSON.stringify([setup.home.players.map(player => player.id), setup.away.players.map(player => player.id), setup.pitch, count, seed]),
    fixture: [setup.home.name + ' vs ' + setup.away.name, setup.pitch].join(' · '),
  };
  const auditReference = useMemo(() => redBallAuditSeries(benchmarks.all[benchmark].label, benchmarks.all[benchmark].matches,
    benchmarkObservations(setup.format, benchmark as BenchmarkPeriod, 'match')), [benchmark, benchmarks, setup.format]);
  const auditRuns = useMemo(() => {
    if (!result) return;
    const { request, value, audit: context } = result;
    const engine = captureAudit(request, context, 'before', redBallAuditSeries('Engine baseline', value.before, value.audit?.before));
    const latest = result.model !== 'before' && value.after
      ? captureAudit(request, context, 'after', redBallAuditSeries('Lab setup', value.after, value.audit?.after))
      : engine;
    return { latest, engine, repeated: result.model !== undefined };
  }, [result]);

  useEffect(() => () => worker.current?.terminate(), []);

  function stop() {
    worker.current?.terminate();
    worker.current = undefined;
    setCompleted(undefined);
  }

  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running || !validSetup || !validSeed) return;
    startBatch(request, auditContext);
  }

  function repeatAudit(snapshot: AuditSnapshot<RedBallBatchRequest>) {
    if (!benchmarks.all[snapshot.context.period]) return;
    setBenchmark(snapshot.context.period);
    setCount(snapshot.request.count);
    setSeed(snapshot.request.seed);
    startBatch(snapshot.request, snapshot.context, snapshot.model);
  }

  function startBatch(job: RedBallBatchRequest, audit: AuditContext, model?: 'before' | 'after') {
    if (worker.current) return;
    setError('');
    try {
      const active = new Worker(new URL('./red-ball-calibration.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      setCompleted(0);
      active.onmessage = ({ data }: MessageEvent<RedBallBatchMessage>) => {
        if (worker.current !== active) return;
        if (data.type === 'progress') { setCompleted(data.completed); return; }
        if (data.type === 'error') setError(data.message);
        else setResult({ key: JSON.stringify(job), value: data.result, request: job, audit, model });
        stop();
      };
      active.onerror = () => {
        if (worker.current !== active) return;
        stop();
        setError('The simulator could not load. Refresh the page and try again.');
      };
      active.postMessage(job);
    } catch {
      stop();
      setError('The batch could not start.');
    }
  }

  return <section className="card delivery-batch" aria-labelledby="red-ball-calibration-heading">
    <h1 id="red-ball-calibration-heading">{title} engine calibration</h1>
    <p>Run complete {isTest ? 'five-day Tests' : 'four-day matches'} with the same squads, pitch and seeds for both engine setups.</p>
    <form onSubmit={run}>
      <div className="delivery-batch-inputs">
        <label className="delivery-lab-field">Matches per setup
          <select value={count} onChange={event => setCount(Number(event.currentTarget.value))} disabled={running}>
            {[250, 500, 1000].map(value => <option value={value} key={value}>{number(value)}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Starting seed
          <input type="number" min={1} max={0xffffffff} step={1} value={fieldValue(seed)} disabled={running}
            onChange={event => setSeed(event.currentTarget.valueAsNumber)} />
        </label>
        <label className="delivery-lab-field">Real benchmark
          <select value={benchmark} onChange={event => setBenchmark(event.currentTarget.value)}>
            {Object.entries(benchmarks.all).map(([id, value]) => <option value={id} key={id}>{value.label}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Compare against
          <select value={baseline} onChange={event => setBaseline(event.currentTarget.value as typeof baseline)} disabled={running}>
            {Object.entries(baselines).map(([id, entry]) => <option value={id} key={id}>{entry.label}</option>)}
          </select>
        </label>
      </div>
      <details className="delivery-batch-tuning">
        <summary>Tune {title} engine weights</summary>
        <label className="delivery-batch-toggle"><input type="checkbox" checked={candidate} disabled={running}
          onChange={event => setCandidate(event.currentTarget.checked)} />Use calibrated {title} model</label>
        {candidate && <fieldset className="delivery-batch-odds" disabled={running}>
          <legend>Scoring, wickets and playing time</legend>
          <div className="delivery-calibration-grid">
            {controlsForRedBall(setup.format).map(([id, label, min, max, step, help]) => <label className="delivery-lab-field" key={id}>
              {label}
              <input type="number" min={min} max={max} step={step} value={fieldValue(calibration[id] ?? 1)}
                onChange={event => setCalibration({ ...calibration, [id]: event.currentTarget.valueAsNumber })} />
              <small>{help}</small>
            </label>)}
          </div>
          <div className="actions"><button type="button" className="secondary" onClick={() => setCalibration(preset)}>Reset {title} weights</button></div>
        </fieldset>}
      </details>
      <div className="actions">
        <button type="submit" className="primary" disabled={running || !validSetup || !validSeed}>Run {number(count)} {unit}</button>
        {running && <button type="button" className="secondary" onClick={stop}>Cancel run</button>}
      </div>
    </form>
    {running && <p role="status">{number(completed ?? 0)} of {number(count)} {unit} per setup complete</p>}
    {error && <p role="alert" className="production-note">{error}</p>}
    {!running && result && result.key !== key && <p className="production-note">Run the batch again to use the current setup.</p>}
    {!running && <>
      <div className="delivery-batch-inputs">
        <label className="delivery-lab-field">Innings to compare
          <select value={innings} onChange={event => setInnings(Number(event.currentTarget.value))}>
            <option value="0">All innings</option>
            {['First', 'Second', 'Third', 'Fourth'].map((label, index) => <option value={index + 1} key={label}>{label} innings</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Score band from
          <input type="number" min={0} max={1500} value={fieldValue(low)} onChange={event => setBand([event.currentTarget.valueAsNumber, high])} />
        </label>
        <label className="delivery-lab-field">Score band to
          <input type="number" min={0} max={1500} value={fieldValue(high)} onChange={event => setBand([low, event.currentTarget.valueAsNumber])} />
        </label>
      </div>
      <RedBallResults reference={benchmarks.all[benchmark]} result={result?.key === key ? result.value : undefined}
        baselineLabel={baselineLabel} innings={innings} band={band} setup={setup} />
      {result?.key === key && result.value.deliveries &&
        <FirstClassDeliveryView data={result.value.deliveries} benchmark={benchmark} benchmarkLabel={benchmarks.all[benchmark].label}
          modelLabel={result.value.after ? 'the lab setup' : baselineLabel} />}
    </>}
    <RealismAuditView format={setup.format} reference={auditReference} context={auditContext} runs={auditRuns} running={running} repeat={repeatAudit} />
    <p className="subtle">{isTest ? 'Men’s Tests' : 'Men’s County Championship matches'} with recorded play, including declared and unfinished innings. The time-loss control models a reduced playing-time budget. Data from <a href={benchmarks.sourceUrl}>Cricsheet</a> under the <a href={benchmarks.licenseUrl}>Open Data Commons Attribution License</a>.</p>
  </section>;
}
