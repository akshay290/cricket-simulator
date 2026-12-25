import { useState } from 'react';
import countyFielding from './county-fielding-benchmark.json';
import countyShots from './county-shot-benchmark.json';
import {
  directionLabels, fieldingLabels, shotLabels, timingLabels, type FieldingDismissal, type FirstClassDeliverySummary,
} from './first-class-delivery';

const number = new Intl.NumberFormat('en-GB');
const tally = (counts: Record<string, number | undefined>) => Object.values(counts).reduce<number>((sum, count) => sum + (count ?? 0), 0);
const share = (count: number, total: number) => total ? `${(100 * count / total).toFixed(1)}%` : '—';

function Distribution<Key extends string>({ title, labels, lab, real, counts = [] }: {
  title: string; labels: Record<Key, string>; lab: Partial<Record<Key, number>>; real?: Partial<Record<Key, number>>;
  counts?: { label: string; values: Partial<Record<Key, number>> }[];
}) {
  const labSize = tally(lab);
  const realSize = real && tally(real);
  return <div className="table-wrap">
    <table className="delivery-lab-table">
      <caption>{title}</caption>
      <thead><tr><th scope="col">Category</th><th scope="col">Lab ({number.format(labSize)})</th>
        {realSize !== undefined && <th scope="col">County ({number.format(realSize)})</th>}
        {counts.map(column => <th scope="col" key={column.label}>{column.label}</th>)}
      </tr></thead>
      <tbody>{(Object.keys(labels) as Key[]).map(key => <tr key={key}>
        <th scope="row">{labels[key]}</th><td>{share(lab[key] ?? 0, labSize)}</td>
        {real && <td>{share(real[key] ?? 0, realSize ?? 0)}</td>}
        {counts.map(column => <td key={column.label}>{number.format(column.values[key] ?? 0)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

const dismissalLabels: Record<FieldingDismissal, string> = {
  catch: 'Caught', stumping: 'Stumped', runOut: 'Run out', other: 'Other dismissals',
};

type Direction = keyof typeof directionLabels;
const { midOff, midOn, ...scoringDirectionLabels } = { ...directionLabels, straight: 'Straight (mid-off to mid-on)' };

function scoringDirections(values: Partial<Record<Direction, number>>) {
  const { midOff = 0, midOn = 0, straight = 0, ...other } = values;
  return { ...other, straight: midOff + midOn + straight };
}

function fieldingReference(benchmark: string) {
  const totals: Record<FieldingDismissal, number> = { catch: 0, stumping: 0, runOut: 0, other: 0 };
  const fielding: Record<string, Partial<Record<FieldingDismissal | 'bowled' | 'lbw', number>>> = countyFielding;
  for (const [year, counts] of Object.entries(fielding)) {
    if (benchmark === 'training' && year >= '2025' || benchmark === 'holdout' && year < '2025') continue;
    for (const kind of Object.keys(totals) as FieldingDismissal[]) totals[kind] += counts[kind] ?? 0;
    totals.other += (counts.bowled ?? 0) + (counts.lbw ?? 0);
  }
  return totals;
}

function Fielders({ fielders }: { fielders: FirstClassDeliverySummary['fielders'] }) {
  const ordered = [...fielders].sort((a, b) => tally(b.actions) - tally(a.actions) || a.name.localeCompare(b.name));
  const actions = Object.keys(fieldingLabels) as (keyof typeof fieldingLabels)[];
  return <details>
    <summary>Fielding actions by player</summary>
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Fielder</th>{actions.map(action => <th scope="col" key={action}>{fieldingLabels[action]}</th>)}</tr></thead>
        <tbody>{ordered.map(fielder => <tr key={fielder.id}>
          <th scope="row">{fielder.name}</th>{actions.map(action => <td key={action}>{number.format(fielder.actions[action] ?? 0)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

function SampleCommentary({ replay }: { replay: FirstClassDeliverySummary['commentary'] }) {
  const [innings, setInnings] = useState(0);
  const [page, setPage] = useState(0);
  const deliveries = replay.innings[innings]?.deliveries ?? [];
  const pageSize = 24;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, deliveries.length);
  return <div className="first-class-detail">
    <h3>Sample match commentary</h3>
    <div className="delivery-batch-inputs">
      <label className="delivery-lab-field">Commentary innings
        <select value={innings} onChange={event => { setInnings(Number(event.currentTarget.value)); setPage(0); }}>
          {replay.innings.map((item, index) => <option key={index} value={index}>{index + 1}. {item.team}</option>)}
        </select>
      </label>
    </div>
    <div className="table-wrap">
      <table className="delivery-lab-table first-class-commentary">
        <thead><tr><th scope="col">Over</th><th scope="col">Commentary</th><th scope="col">Control</th><th scope="col">Score</th></tr></thead>
        <tbody>{deliveries.slice(start, end).map(delivery => <tr key={delivery.number}>
          <th scope="row">{delivery.over}</th><td>{delivery.text}
            {delivery.note && <strong className="delivery-commentary-note">{delivery.note}</strong>}
          </td>
          <td>{delivery.controlled === undefined ? '—' : delivery.controlled ? 'Controlled' : 'Uncontrolled'}</td>
          <td>{delivery.score}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="actions">
      <button type="button" className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous balls</button>
      <button type="button" className="secondary" disabled={end >= deliveries.length} onClick={() => setPage(page + 1)}>Next balls</button>
      <span role="status">{start + 1}–{end} of {number.format(deliveries.length)} deliveries · Seed {replay.seed}</span>
    </div>
  </div>;
}

export function FirstClassDeliveryView({ data, benchmark, benchmarkLabel, modelLabel }: {
  data: FirstClassDeliverySummary; benchmark: string; benchmarkLabel: string; modelLabel: string;
}) {
  const [batter, setBatter] = useState('all');
  const stats = data.batters.find(player => String(player.id) === batter)?.stats ?? data.batting;
  const years = Object.keys(countyShots.seasons).sort();
  const matches = tally(countyShots.seasons);
  const real = countyShots.batting;
  return <section className="first-class-detail" aria-labelledby="first-class-detail-heading">
    <h2 id="first-class-detail-heading">Delivery detail</h2>
    <p>{number.format(data.matches)} simulated matches using {modelLabel}. Shot, direction and timing are inferred from the completed deliveries.</p>
    <div className="delivery-batch-inputs">
      <label className="delivery-lab-field">Batting statistics
        <select value={batter} onChange={event => setBatter(event.currentTarget.value)}>
          <option value="all">All batters</option>
          {[...data.batters].sort((a, b) => a.name.localeCompare(b.name)).map(player =>
            <option key={player.id} value={String(player.id)}>{player.name}</option>)}
        </select>
      </label>
    </div>
    <p><strong>Controlled shots</strong> {share(stats.controlled, stats.classifiedControl)} (lab, {number.format(stats.classifiedControl)} classified)
      {' · '}{share(real.controlled, real.classifiedControl)} (county, {number.format(real.classifiedControl)} classified)</p>
    <div className="first-class-breakdowns">
      <Distribution title="Shot mix" labels={shotLabels} lab={stats.shots} real={real.shots}
        counts={[{ label: 'Lab runs', values: stats.runsByShot }, { label: 'Lab wickets', values: stats.wicketsByShot }]} />
      <Distribution title="Scoring direction" labels={scoringDirectionLabels}
        lab={scoringDirections(stats.directions)} real={scoringDirections(real.directions)} />
      <Distribution title="Timing at contact" labels={timingLabels} lab={stats.timing} />
    </div>
    <p className="subtle">The county batting comparison uses {number.format(countyShots.batterBalls)} balls from {matches} sampled matches across {years[0]}–{years.at(-1)}, with all batters included. Control excludes leaves and unclassified balls. Direction uses scoring shots with a known zone. Timing grades are simulated. <a href={countyShots.sourceUrl}>Himanish Ganjoo’s cricket data</a>.</p>
    <Distribution title={`Dismissal methods · ${benchmarkLabel}`} labels={dismissalLabels} lab={data.dismissals} real={fieldingReference(benchmark)} />
    <Fielders fielders={data.fielders} />
    <SampleCommentary replay={data.commentary} />
  </section>;
}
