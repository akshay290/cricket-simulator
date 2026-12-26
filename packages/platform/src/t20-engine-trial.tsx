import { useState } from 'react';
import type { MatchOptions, MatchState, TeamInput } from '../../match-engine/src/engine';
import type { MatchPlan, SquadPlayer } from './production-data';

const versions = [
  { label: 'v2.1', id: 't20-learned-v2.1' },
  { label: 'CatBoost trial', id: 't20-catboost-10-trial-v1' },
] as const;
const initialSeed = 7634;

type TrialEngine = Pick<typeof import('../../match-engine/src/engine'), 'createMatch' | 'simulate' | 'formatOvers'>;
type TrialOptions = {
  clubName: string;
  lineup: readonly SquadPlayer[];
  plan: MatchPlan;
  pitch: string;
  pitchProfile?: MatchOptions['pitchProfile'];
};
type TrialRow = {
  label: string;
  innings: string[];
  result: string;
};
type TrialRun = { setupKey: string; seed: number; matches: TrialRow[] };

function practiceTeam(id: string, name: string, lineup: readonly SquadPlayer[], plan: MatchPlan): TeamInput {
  return {
    id,
    name,
    players: lineup.map(player => ({ ...player, style: player.style ?? player.bowlingStyle })),
    battingIntent: plan.intent,
    bowlingOrder: [...(plan.bowlers ?? [])],
    wicketKeeperId: plan.keeperId || undefined,
    fieldPreset: plan.fieldPreset === 'attacking' || plan.fieldPreset === 'boundary' ? plan.fieldPreset : 'balanced',
  };
}

function inningsScores(match: MatchState, formatOvers: TrialEngine['formatOvers']) {
  return match.innings.map(innings => {
    const team = innings.teamId === match.home.id ? match.home : match.away;
    return `${team.name} ${innings.runs}/${innings.wickets} (${formatOvers(innings.balls)} ov)`;
  });
}

function compareMatches(engine: TrialEngine, options: TrialOptions, seed: number): TrialRow[] {
  const { clubName, lineup, plan, pitch, pitchProfile } = options;
  const homeId = 'trial-club';
  return versions.map(version => {
    const match = engine.createMatch({
      home: practiceTeam(homeId, clubName, lineup, plan),
      away: practiceTeam('trial-practice', 'Practice XI', lineup, plan),
      format: 'T20',
      engineVersion: 'v2',
      t20Calibration: version.id,
      managedTeamId: homeId,
      toss: plan.toss,
      pitch,
      ...(pitchProfile ? { pitchProfile: { ...pitchProfile } } : {}),
      seed,
    });
    if (match.t20Calibration?.version !== version.id) throw new Error('The requested trial model could not be loaded.');
    engine.simulate(match);
    if (match.status !== 'complete' || !match.result || match.innings.length !== 2) {
      throw new Error('The practice match could not finish.');
    }
    return { label: version.label, innings: inningsScores(match, engine.formatOvers), result: match.result.text };
  });
}

export function T20EngineTrial(options: TrialOptions) {
  const [run, setRun] = useState<TrialRun>();
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const { lineup } = options;
  const completeXI = lineup.length === 11 && new Set(lineup.map(player => player.id)).size === 11;
  const setupKey = JSON.stringify(options);
  const active = run?.setupKey === setupKey ? run : undefined;

  async function simulate(seed: number) {
    setError('');
    setRunning(true);
    let engine: TrialEngine | undefined;
    try {
      engine = await import('../../match-engine/src/engine');
      setRun({ setupKey, seed, matches: compareMatches(engine, options, seed) });
    } catch (failure) {
      setError(engine && failure instanceof Error ? failure.message : 'The trial engine could not load. Reload this page and try again.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="card" aria-labelledby="t20-engine-trial-title" aria-busy={running}>
      <div className="section-header">
        <div><h2 id="t20-engine-trial-title">T20 engine trial</h2>
          <p className="subtle">Compare v2.1 and CatBoost in two practice matches with copies of your T20 XI. Both engines use the same pitch and starting seed.</p>
        </div>
        <div className="actions">
          <button type="button" className="secondary" disabled={!completeXI || running}
            onClick={() => void simulate(active ? active.seed + 1 : initialSeed)}>
            {running ? 'Running comparison…' : active ? 'Try another seed' : 'Run practice comparison'}
          </button>
        </div>
      </div>
      {!completeXI && <p className="subtle">Select eleven T20 players to run the trial.</p>}
      {error && <p className="production-note" role="alert">{error}</p>}
      {active && <div aria-live="polite">
        <p className="subtle">Starting seed {active.seed} · {options.pitch} pitch</p>
        <div className="table-wrap" role="region" aria-label="Practice match comparison" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Engine</th><th scope="col">First innings</th><th scope="col">Chase</th><th scope="col">Result</th></tr></thead>
            <tbody>{active.matches.map(row => <tr key={row.label}>
              <th scope="row">{row.label}</th>
              <td>{row.innings[0]}</td><td>{row.innings[1]}</td><td>{row.result}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>}
    </section>
  );
}
