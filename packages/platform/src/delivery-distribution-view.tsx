import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  auditedOdi, auditedT20, calibratedOdi, calibratedT20, calibrationControls, formatDismissalShare, initialOdiShape, initialShape, scoreDistributionGap, summarizeSamples,
  validCalibration, validScoringShape, wicketDistributionGap,
  type DistributionMessage, type DistributionRequest, type DistributionResult,
} from './delivery-distribution';
import { DistributionCharts, type DistributionSeries } from './delivery-distribution-charts';
import { benchmarksFor, benchmarkFormats, groupsFor, type InningsBenchmark, type TargetGroup } from './innings-benchmark';
import { practicePhaseLimits, type InningsPhase, type PracticeFormat } from './delivery-innings';
import { bowlerDismissalKeys, bowlerDismissalLabels, sumBowlerDismissals } from './bowler-dismissals';
import { extraKeys, extraLabels, formatExtrasRate, sumExtraRuns } from './extras-calibration';
import { benchmarkObservations, limitedAuditSeries } from './realism-audit';
import { captureAudit, RealismAuditView, type AuditContext, type AuditSnapshot } from './realism-audit-view';

const formatNumber = (number: number) => number.toLocaleString('en-GB');
const signedPercent = (value: number) => `${value > 0 ? '+' : ''}${value}%`;
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const runRange = (range: readonly number[]) => range.map(value => Math.round(value)).join('–');
const fieldValue = (value: number) => Number.isNaN(value) ? '' : value;

function DistributionResults({ result, band, benchmark, format, baselineLabel }: {
  result?: DistributionResult; band: [number, number] | null; benchmark: InningsBenchmark; format: PracticeFormat;
  baselineLabel: string;
}) {
  const results = useMemo(() => {
    const wins = benchmark.chaseTargets?.filter((target, index) => benchmark.samples[index].runs >= target).length;
    const groups: (Pick<InningsBenchmark, 'label' | 'samples' | 'phases'> & { wins?: number })[] = [{ ...benchmark, wins }];
    if (result) groups.push({ label: baselineLabel, samples: result.before, phases: result.beforePhases, wins: result.chaseWins?.before });
    if (result?.after && result.afterPhases) groups.push({ label: 'Lab setup', samples: result.after, phases: result.afterPhases, wins: result.chaseWins?.after });
    return groups.map(group => ({
      ...group, statistics: summarizeSamples(group.samples, band ?? [1, 0]),
      wickets: group.samples.reduce((total, sample) => total + sample.wickets, 0),
      runOuts: group.samples.reduce((total, sample) => total + (sample.runOuts ?? 0), 0),
      dismissals: sumBowlerDismissals(group.samples),
      extras: sumExtraRuns(group.samples),
      balls: group.phases.reduce((total, phase) => total + phase.balls, 0),
    }));
  }, [result, band, benchmark, baselineLabel]);
  const series: DistributionSeries[] = results.map(({ label, samples, statistics }) => ({
    label, samples, wicketCounts: statistics.wicketCounts,
  }));
  return <div className="delivery-batch-results">
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Result</th>{results.map(item => <th scope="col" key={item.label}>{item.label}</th>)}</tr></thead>
        <tbody>
          <tr><th scope="row">Innings</th>{results.map(item => <td key={item.label}>{formatNumber(item.samples.length)}</td>)}</tr>
          <tr><th scope="row">Average score</th>{results.map(item => <td key={item.label}><strong>{item.statistics.averageRuns.toFixed(1)}</strong></td>)}</tr>
          <tr><th scope="row">Average wickets lost</th>{results.map(item => <td key={item.label}>{item.statistics.averageWickets.toFixed(2)}</td>)}</tr>
          {bowlerDismissalKeys.map(method => <tr key={method}>
            <th scope="row">{bowlerDismissalLabels[method]} (% of wickets)</th>
            {results.map(item => <td key={item.label}>{formatDismissalShare(item.dismissals[method], item.wickets)}</td>)}
          </tr>)}
          <tr><th scope="row">Run-outs (% of wickets)</th>
            {results.map(item => <td key={item.label}>{formatDismissalShare(item.runOuts, item.wickets)}</td>)}</tr>
          {extraKeys.map(key => <tr key={key}>
            <th scope="row">{extraLabels[key]} (per 100 legal balls)</th>
            {results.map(item => <td key={item.label}>{formatExtrasRate(item.extras[key], item.balls)}</td>)}
          </tr>)}
          <tr><th scope="row">All out</th>{results.map(item => <td key={item.label}>{percent(item.statistics.wicketCounts[10] / item.samples.length)}</td>)}</tr>
          {benchmark.chaseTargets && <tr><th scope="row">Chases won</th>{results.map(item => <td key={item.label}>{item.wins === undefined ? '—' : percent(item.wins / item.samples.length)}</td>)}</tr>}
          <tr><th scope="row">Median score</th>{results.map(item => <td key={item.label}>{runRange([item.statistics.median])}</td>)}</tr>
          <tr><th scope="row">Middle 80% of scores</th>{results.map(item => <td key={item.label}>{runRange(item.statistics.centralRange)}</td>)}</tr>
          <tr><th scope="row">Most common 10-run band</th>{results.map(item => {
            const [low, count] = item.statistics.commonBand;
            return <td key={item.label}>{low}–{low + 9} ({percent(count / item.samples.length)})</td>;
          })}</tr>
          <tr><th scope="row">Lowest to highest score</th>{results.map(item => <td key={item.label}>{runRange(item.statistics.observedRange)}</td>)}</tr>
          {band && <tr><th scope="row">In your target range</th>{results.map(item => <td key={item.label}>{percent(item.statistics.inBand)}</td>)}</tr>}
          {result && <>
            <tr><th scope="row" title="Largest difference in cumulative share at any score">Score distribution gap</th>
              {results.map((item, index) => <td key={item.label}>{index ? percent(scoreDistributionGap(item.samples, benchmark.samples)) : '—'}</td>)}</tr>
            <tr><th scope="row" title="Share of innings that would have to move to another wicket count">Wicket distribution gap</th>
              {results.map((item, index) => <td key={item.label}>{index ? percent(wicketDistributionGap(item.statistics.wicketCounts, results[0].statistics.wicketCounts)) : '—'}</td>)}</tr>
          </>}
        </tbody>
      </table>
    </div>
    <DistributionCharts series={series} target={band} />
    <PhaseResults results={results} format={format} />
  </div>;
}

function PhaseResults({ results, format }: { results: { label: string; phases: InningsPhase[] }[]; format: PracticeFormat }) {
  const [powerplay, death] = practicePhaseLimits[format].map(balls => balls / 6);
  const phaseNames = [`Powerplay (1–${powerplay})`, `Middle (${powerplay + 1}–${death})`, `Death (${death + 1}–${format === 'ODI' ? 50 : 20})`];
  const rows = [
    ['Runs per over', (phase: InningsPhase) => (6 * phase.runs / phase.balls).toFixed(2)],
    ['Wickets per 100 legal balls', (phase: InningsPhase) => (100 * phase.wickets / phase.balls).toFixed(2)],
    ['Dot-ball rate', (phase: InningsPhase) => percent(phase.dots / phase.balls)],
    ['Boundaries per 100 legal balls', (phase: InningsPhase) => (100 * (phase.fours + phase.sixes) / phase.balls).toFixed(2)],
  ] as const;
  return <details className="delivery-batch-tuning">
    <summary>Compare powerplay, middle and death overs</summary>
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Phase</th><th scope="col">Measure</th>
          {results.map(item => <th scope="col" key={item.label}>{item.label}</th>)}</tr></thead>
        {phaseNames.map((phase, index) => <tbody key={phase}>
          {rows.map(([label, value], row) => <tr key={label}>
            {row === 0 && <th scope="rowgroup" rowSpan={rows.length}>{phase}</th>}
            <th scope="row">{label}</th>{results.map(item => <td key={item.label}>
              {item.phases[index].balls > 0 ? value(item.phases[index]) : '—'}</td>)}
          </tr>)}
        </tbody>)}
      </table>
    </div>
  </details>;
}

export function InningsDistribution({ inputs, canRun, auditFixture }: {
  inputs: DistributionRequest['inputs']; canRun: boolean; auditFixture?: string;
}) {
  const format = inputs.format ?? 'T20';
  const source = benchmarkFormats[format].archive;
  const targetGroups = groupsFor(format);
  const previousCalibration = format === 'ODI' ? calibratedOdi : calibratedT20;
  const defaultCalibration = auditFixture ? (format === 'ODI' ? auditedOdi : auditedT20) : previousCalibration;
  const defaultShape = format === 'ODI' ? initialOdiShape : initialShape;
  const [count, setCount] = useState(1000);
  const [seed, setSeed] = useState(7634);
  const [tune, setTune] = useState(true);
  const [shape, setShape] = useState(defaultShape);
  const [comparePreset, setComparePreset] = useState(Boolean(auditFixture));
  const [candidate, setCandidate] = useState(true);
  const [calibration, setCalibration] = useState(defaultCalibration);
  const [innings, setInnings] = useState<'first' | 'chase'>('first');
  const [benchmark, setBenchmark] = useState<keyof ReturnType<typeof benchmarksFor>>('all');
  const [targetGroup, setTargetGroup] = useState<TargetGroup>('all');
  const [targetRange, setTargetRange] = useState(() =>
    summarizeSamples(benchmarksFor(format, false).all.samples, [0, 0]).centralRange.map(Math.round));
  const [targetLow, targetHigh] = targetRange;
  const [completed, setCompleted] = useState<number>();
  const [result, setResult] = useState<{
    key: string; value: DistributionResult; request: DistributionRequest; audit?: AuditContext; model?: 'before' | 'after';
  }>();
  const [error, setError] = useState('');
  const worker = useRef<Worker | undefined>(undefined);
  const benchmarks = useMemo(() => benchmarksFor(format, innings === 'chase', targetGroup), [format, innings, targetGroup]);
  const reference = benchmarks[benchmark];
  const request: DistributionRequest = { inputs: auditFixture ? { ...inputs, audit: true } : inputs, count, seed, shape: tune ? shape : undefined,
    calibration: candidate ? calibration : undefined, chaseTargets: reference.chaseTargets,
    baseline: comparePreset ? { calibration: previousCalibration, shape: defaultShape } : undefined };
  const baselineLabel = comparePreset ? 'Previous lab preset' : 'Current engine';
  const key = JSON.stringify(request);
  const running = completed !== undefined;
  const validSeed = Number.isSafeInteger(seed) && seed >= 1 && seed <= 0xffffffff;
  const validShape = !tune || validScoringShape(shape);
  const validEngine = !candidate || validCalibration(calibration);
  const band: [number, number] | null = Number.isInteger(targetLow) && Number.isInteger(targetHigh) &&
    targetLow >= 0 && targetHigh >= targetLow && targetHigh <= 1000 ? [targetLow, targetHigh] : null;
  const auditReference = useMemo(() => auditFixture ? limitedAuditSeries(reference.label, reference.samples, reference.phases,
    benchmarkObservations(format, benchmark, innings === 'first' ? 'first' : targetGroup),
    reference.chaseTargets?.filter((target, index) => reference.samples[index].runs >= target).length) : undefined,
  [auditFixture, benchmark, format, innings, reference, targetGroup]);
  const auditContext: AuditContext | undefined = auditFixture ? {
    period: benchmark,
    situation: innings === 'first' ? 'first' : targetGroup,
    pairing: JSON.stringify([inputs.lineup.map(player => player.id), inputs.opposition?.lineup.map(player => player.id),
      inputs.pitchLabel ?? inputs.pitch, count, seed]),
    fixture: [auditFixture, inputs.pitchLabel, innings === 'chase' ? targetGroups[targetGroup].label : 'Batting first'].filter(Boolean).join(' · '),
  } : undefined;
  const auditRuns = useMemo(() => {
    if (!result?.audit) return;
    const { request, audit: context, value } = result;
    const engine = captureAudit(request, context, 'before', limitedAuditSeries(request.baseline ? 'Previous lab preset' : 'Current engine', value.before, value.beforePhases,
      value.audit?.before, value.chaseWins?.before));
    const latest = result.model !== 'before' && value.after && value.afterPhases
      ? captureAudit(request, context, 'after', limitedAuditSeries('Lab setup', value.after, value.afterPhases,
        value.audit?.after, value.chaseWins?.after))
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
    if (!canRun || running || !validShape || !validSeed || !validEngine) return;
    startBatch(request, auditContext);
  }

  function repeatAudit(snapshot: AuditSnapshot<DistributionRequest>) {
    const { period, situation } = snapshot.context;
    if (period === 'recent' || situation === 'match') return;
    setBenchmark(period);
    setInnings(situation === 'first' ? 'first' : 'chase');
    setTargetGroup(situation === 'first' ? 'all' : situation);
    setCount(snapshot.request.count);
    setSeed(snapshot.request.seed);
    setComparePreset(Boolean(snapshot.request.baseline));
    startBatch(snapshot.request, snapshot.context, snapshot.model);
  }

  function startBatch(job: DistributionRequest, audit?: AuditContext, model?: 'before' | 'after') {
    if (worker.current) return;
    setError('');
    try {
      const active = new Worker(new URL('./delivery-distribution.worker.ts', import.meta.url), { type: 'module' });
      worker.current = active;
      setCompleted(0);
      active.onmessage = ({ data }: MessageEvent<DistributionMessage>) => {
        if (worker.current !== active) return;
        if (data.type === 'progress') {
          setCompleted(data.completed);
          return;
        }
        if (data.type === 'error') setError(data.message);
        else setResult({ key: JSON.stringify(job), value: data.result, request: job, audit, model });
        stop();
      };
      active.onerror = () => {
        if (worker.current !== active) return;
        stop();
        setError('The batch simulator could not load. Refresh the page and try again.');
      };
      active.postMessage(job);
    } catch {
      stop();
      setError('The batch simulator could not start.');
    }
  }

  const shapeFields = [['low', 'Low'], ['centre', 'Base'], ['high', 'High']] as const;
  return <section className="card delivery-batch" aria-labelledby="delivery-batch-title">
    <h2 id="delivery-batch-title">{format} engine calibration</h2>
    <p>Compare the same XI and seeds against {format === 'ODI' ? 'men’s ODI results' : 'real IPL results'}. The Lab setup uses your player and conditions edits.</p>
    <form onSubmit={run}>
      <div className="delivery-batch-inputs">
        <label className="delivery-lab-field">Innings per setup
          <select value={count} disabled={running} onChange={event => setCount(Number(event.currentTarget.value))}>
            {[250, 500, 1000, 2000].map(size => <option key={size} value={size}>{formatNumber(size)}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Starting seed
          <input type="number" min={1} max={0xffffffff} step={1} value={fieldValue(seed)} disabled={running}
            onChange={event => setSeed(event.currentTarget.valueAsNumber)} />
        </label>
        <label className="delivery-lab-field">Innings to simulate
          <select value={innings} onChange={event => setInnings(event.currentTarget.value as typeof innings)}>
            <option value="first">Batting first</option><option value="chase">Chase recorded targets</option>
          </select>
        </label>
        {innings === 'chase' && <label className="delivery-lab-field">Target runs
          <select value={targetGroup} onChange={event => setTargetGroup(event.currentTarget.value as keyof typeof targetGroups)}>
            {Object.entries(targetGroups).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
          </select>
        </label>}
        <label className="delivery-lab-field">Real benchmark
          <select value={benchmark} onChange={event => setBenchmark(event.currentTarget.value as typeof benchmark)}>
            {Object.entries(benchmarks).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}
          </select>
        </label>
        {auditFixture && <label className="delivery-lab-field">Compare against
          <select value={comparePreset ? 'preset' : 'engine'} disabled={running}
            onChange={event => setComparePreset(event.currentTarget.value === 'preset')}>
            <option value="preset">Previous lab preset</option>
            <option value="engine">Default v2 engine</option>
          </select>
        </label>}
      </div>
      <details className="delivery-batch-tuning">
        <summary>Tune engine weights</summary>
        <label className="delivery-batch-toggle">
          <input type="checkbox" checked={candidate} onChange={event => setCandidate(event.currentTarget.checked)} />
          Use calibrated {format} model
        </label>
        {candidate && <fieldset className="delivery-batch-odds">
          <legend>Engine multipliers</legend>
          <div className="delivery-calibration-grid">
            {calibrationControls.map(([key, label, minimum, maximum, help]) => <label className="delivery-lab-field" key={key}>
              {label}
              <input type="number" step={.01} min={minimum} max={maximum} value={fieldValue(calibration[key] ?? 1)}
                onChange={event => setCalibration({ ...calibration, [key]: event.currentTarget.valueAsNumber })} />
              <small>{help}{key === 'pressure' && ' First innings omit the chase.'}</small>
            </label>)}
          </div>
          <div className="actions"><button type="button" className="secondary" onClick={() => setCalibration(defaultCalibration)}>Reset engine weights</button></div>
        </fieldset>}
      </details>
      <details className="delivery-batch-tuning">
        <summary>Tune scoring and spread</summary>
        <label className="delivery-batch-toggle">
          <input type="checkbox" checked={tune} disabled={running} onChange={event => setTune(event.currentTarget.checked)} />
          Tune the edited setup’s scoring odds
        </label>
        {tune && <fieldset disabled={running} className="delivery-batch-odds">
          <legend>Scoring odds adjustment (%)</legend>
          <div className="delivery-batch-inputs">
            {shapeFields.map(([field, label]) => <label className="delivery-lab-field" key={field}>{label}
              <input type="number" min={-80} max={200} step={1} value={fieldValue(shape[field])}
                onChange={event => setShape({ ...shape, [field]: event.currentTarget.valueAsNumber })} />
            </label>)}
          </div>
          <label className="delivery-lab-field delivery-batch-concentration">
            Concentration toward base <output>{shape.concentration.toFixed(1)}</output>
            <input type="range" min={.5} max={5} step={.1} value={shape.concentration}
              onChange={event => setShape({ ...shape, concentration: event.currentTarget.valueAsNumber })} />
          </label>
          <p className="subtle">Each innings samples one adjustment between Low and High. Higher concentration puts more draws near Base.</p>
          {!validShape && <p role="alert">Set Low ≤ Base ≤ High, within −80% to +200%.</p>}
        </fieldset>}
      </details>
      <div className="actions">
        <button className="primary" type="submit" disabled={!canRun || !validSeed || !validShape || !validEngine || running}>Run {formatNumber(count)} innings</button>
        {running && <button type="button" className="secondary" onClick={stop}>Cancel run</button>}
      </div>
    </form>
    {running && <p role="status">{formatNumber(completed ?? 0)} of {formatNumber(count)} innings per setup complete</p>}
    {error && <p role="alert" className="production-note">{error}</p>}
    {!running && result && result.key !== key && <p className="production-note">Run the batch again to use your current settings.</p>}
    {!running && <>
      <fieldset className="delivery-batch-target">
        <legend>Target score range</legend>
        <div className="delivery-batch-inputs">
          <label className="delivery-lab-field">From
            <input type="number" min={0} max={1000} value={fieldValue(targetLow)}
              onChange={event => setTargetRange([event.currentTarget.valueAsNumber, targetHigh])} />
          </label>
          <label className="delivery-lab-field">To
            <input type="number" min={0} max={1000} value={fieldValue(targetHigh)}
              onChange={event => setTargetRange([targetLow, event.currentTarget.valueAsNumber])} />
          </label>
        </div>
        {!band && <p role="alert">Enter a valid score range.</p>}
      </fieldset>
      <DistributionResults result={result?.key === key ? result.value : undefined} band={band} benchmark={reference} format={format}
        baselineLabel={baselineLabel} />
    </>}
    {auditContext && auditReference && <RealismAuditView format={format} reference={auditReference}
      context={auditContext} chase={innings === 'chase'} runs={auditRuns} running={running} repeat={repeatAudit} />}
    <p className="subtle">{innings === 'first' ? `Full-length men’s ${format === 'ODI' ? 'ODI' : 'IPL'} fixtures, including all-outs.` : 'Each simulation chases an actual target from the selected seasons and ends when the chase is won or the innings is complete.'} Rain-adjusted games, no-results and Super Overs are excluded. Ball-by-ball data from <a href={source.sourceUrl}>Cricsheet</a> under the <a href={source.licenseUrl}>Open Data Commons Attribution License</a>.</p>
  </section>;
}
