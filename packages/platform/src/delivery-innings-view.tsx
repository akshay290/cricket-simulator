import { useState } from 'react';
import { comparePracticeInnings, getDeliveryInningsEngine } from './delivery-innings';
import { InningsDistribution } from './delivery-distribution-view';
import type { SquadPlayer } from './production-data';

type InningsInputs = Omit<Parameters<typeof comparePracticeInnings>[1], 'seed'>;
type Comparison = ReturnType<typeof comparePracticeInnings>;

type Simulation = { inputKey: string; seed: number; comparison: Comparison };

const initialSeed = 7634;
const signed = (value: number) => value > 0 ? '+' + value : value < 0 ? '−' + Math.abs(value) : '0';

function InningsScore({ label, innings }: { label: string; innings: Comparison['before'] }) {
  return <div className="delivery-innings-score" role="group" aria-label={label + ' innings'}>
    <h3>{label}</h3>
    <strong>{innings.runs}/{innings.wickets}</strong>
    <span>{innings.overs} overs</span>
    {innings.wickets === 10 && <span>All out</span>}
  </div>;
}

function InningsBatting({ comparison }: { comparison: Comparison }) {
  const byId = new Map(comparison.after.batting.map(row => [row.id, row]));
  const battingScore = (row?: Comparison['before']['batting'][number]) => !row?.started ? 'Did not bat'
    : `${row.runs}${row.dismissal ? '' : '*'} (${row.balls})`;
  return <details className="delivery-innings-disclosure">
    <summary>Compare batting scorecards</summary>
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Batter</th><th scope="col">Before · runs (balls)</th><th scope="col">After · runs (balls)</th></tr></thead>
        <tbody>{comparison.before.batting.map(row => <tr key={row.id}>
          <th scope="row">{row.name}</th><td>{battingScore(row)}</td><td>{battingScore(byId.get(row.id))}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <small>* Not out</small>
  </details>;
}

export function InningsComparison({ inputs, squad, backHref, auditFixture }: {
  auditFixture?: string;
  inputs: InningsInputs;
  squad: SquadPlayer[];
  backHref?: string;
}) {
  const [simulation, setSimulation] = useState<Simulation>();
  const [error, setError] = useState('');
  const format = inputs.format ?? 'T20';
  const inputKey = JSON.stringify(inputs);
  const active = simulation?.inputKey === inputKey ? simulation.comparison : undefined;
  const xiIds = new Set(inputs.lineup.map(player => player.id));
  const opposing = inputs.opposition?.lineup ?? inputs.lineup;
  const opposingIds = new Set(opposing.map(player => player.id));
  const completeXI = inputs.lineup.length === 11 && xiIds.size === 11 && opposing.length === 11 && opposingIds.size === 11;
  const outsideXI = [
    [inputs.batterId, inputs.ratings.batter], [inputs.bowlerId, inputs.ratings.bowler],
    [inputs.keeperId, inputs.ratings.keeper], [inputs.fielderId, inputs.ratings.fielders],
  ].flatMap(([id, ratings], index) => typeof id === 'string' && id && !(index === 0 ? xiIds : opposingIds).has(id) && (
    !!ratings || (id === inputs.bowlerId && inputs.matchEdits?.style)
  ) ? squad.filter(player => player.id === id).map(player => player.name) : []);
  const skippedPlayers = [...new Set(outsideXI)];

  function simulate(seed: number) {
    setError('');
    const engine = getDeliveryInningsEngine();
    if (!engine) {
      setError('The innings engine could not load. Reload the Delivery Lab and try again.');
      return;
    }
    try {
      const comparison = comparePracticeInnings(engine, { ...inputs, seed });
      setSimulation({ inputKey, seed, comparison });
    } catch {
      setError(`The innings couldn’t finish. Check that your ${format} XI has eleven available players and try again.`);
    }
  }

  return <><section className="card delivery-innings" aria-labelledby="delivery-innings-title">
    <div className="section-header"><h2 id="delivery-innings-title">Full {format} innings</h2></div>
    <p>{inputs.opposition ? 'The batting XI faces the selected bowling XI.' : `Your ${format} XI bats in its saved order against a practice copy of the same XI.`} Both simulations start with the same random seed.</p>
    {completeXI ? <details className="delivery-innings-disclosure">
      <summary>View {format} batting order</summary>
      <ol className="delivery-innings-order">{inputs.lineup.map(player => <li key={player.id}>{player.name}</li>)}</ol>
    </details> : <p className="production-note">
      Select eleven players {backHref && <>in <a href={backHref}>Squad &amp; XI</a> </>}for {format} to run this comparison.
    </p>}
    {skippedPlayers.length > 0 && <p className="production-note">{skippedPlayers.join(', ')} {skippedPlayers.length === 1
      ? `is outside your ${format} XI. That player’s edits apply only to the delivery preview.`
      : `are outside your ${format} XI. Their edits apply only to the delivery preview.`}</p>}
    <div className="actions delivery-innings-actions">
      <button type="button" className="primary" disabled={!completeXI}
        onClick={() => simulate(simulation?.seed ?? initialSeed)}>Simulate innings</button>
      {active && <button type="button" className="secondary"
        onClick={() => simulate((simulation?.seed ?? initialSeed) + 1)}>Try another innings</button>}
    </div>
    {error && <p className="production-note" role="alert">{error}</p>}
    <div aria-live="polite">
      {active ? <>
        <div className="delivery-innings-scores">
          <InningsScore label="Before" innings={active.before} />
          <InningsScore label="After" innings={active.after} />
        </div>
        <p className="delivery-innings-delta">Change in score · {signed(active.after.runs - active.before.runs)} runs and {signed(active.after.wickets - active.before.wickets)} wickets lost</p>
      </> : simulation && <p className="production-note">The setup changed. Simulate again to compare it with the original.</p>}
    </div>
    {active && <InningsBatting comparison={active} />}
  </section><InningsDistribution key={format} inputs={inputs} canRun={completeXI} auditFixture={auditFixture} /></>;
}
