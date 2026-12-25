import { useMemo, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { DeliveryLab } from './delivery-lab';
import type { DeliveryLabData, MatchPlan, SquadPlayer } from './production-data';
import type { PracticeFormat } from './delivery-innings';
import { RedBallCalibrationView } from './red-ball-calibration-view';
import type { RedBallFormat } from './red-ball-calibration';
import type { TeamInput } from '../../match-engine/src/engine';
import './production.css';

interface PracticeCareer {
  teams: { id: string; name: string }[];
}

interface CareerFixture {
  createCareer(seed: number, options: { production: boolean }): PracticeCareer;
  getSquad(career: PracticeCareer, id: string): SquadPlayer[];
  getLineup(career: PracticeCareer, id: string, format: PracticeFormat | 'FC'): SquadPlayer[];
}

interface TestNation {
  id: string;
  name: string;
}

interface TestNationSide extends TestNation {
  roster: SquadPlayer[];
  lineup: string[];
}

interface InternationalFixture {
  nations: TestNation[];
  createSeries(options: { homeId: string; awayId: string; tests: number; seed: number }): { home: TestNationSide; away: TestNationSide };
}

const root = document.getElementById('root');
if (!root) throw new Error('The development Lab container is unavailable.');
const model = (globalThis as unknown as { CricketCareer: CareerFixture }).CricketCareer;
const career = model.createCareer(7634, { production: true });

function planFor(lineup: SquadPlayer[], pitch: string): MatchPlan {
  const keeper = [...lineup].sort((a, b) => (b.keeping ?? 0) - (a.keeping ?? 0))[0];
  return { intent: 'balanced', pitch, toss: 'auto', keeperId: keeper?.id };
}

function RedBallDevelopment({ format, formatPicker }: { format: RedBallFormat; formatPicker: ReactNode }) {
  const international = format === 'TEST' ? (globalThis as unknown as { CricketInternational: InternationalFixture }).CricketInternational : undefined;
  const teams = international?.nations ?? career.teams;
  const [home, setHome] = useState(teams[0].id);
  const [away, setAway] = useState(teams[1].id);
  const [pitch, setPitch] = useState('Balanced');
  const sides = useMemo(() => {
    function team(side: TestNation, players: SquadPlayer[]): TeamInput {
      return { ...side, players, battingIntent: format === 'TEST' ? 'Cautious' : 'Balanced', wicketKeeperId: planFor(players, pitch).keeperId };
    }
    if (!international) {
      const domestic = (id: string) => team(career.teams.find(club => club.id === id)!, model.getLineup(career, id, 'FC'));
      return { home: domestic(home), away: domestic(away) };
    }
    const series = international.createSeries({ homeId: home, awayId: away, tests: 1, seed: 7634 });
    function internationalTeam(side: TestNationSide): TeamInput {
      const roster = new Map(side.roster.map(player => [player.id, player]));
      const players = side.lineup.flatMap(id => roster.get(id) ?? []);
      return team({ id: side.id, name: side.name }, players);
    }
    return { home: internationalTeam(series.home), away: internationalTeam(series.away) };
  }, [format, international, home, away, pitch]);

  return <>
    <section className="card" aria-label="Development fixture">
      <div className="delivery-batch-inputs">
        {formatPicker}
        <label className="delivery-lab-field">Home {format === 'TEST' ? 'Test' : 'first-class'} XI
          <select value={home} onChange={event => setHome(event.currentTarget.value)}>
            {teams.map(team => <option value={team.id} key={team.id} disabled={team.id === away}>{team.name}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Away {format === 'TEST' ? 'Test' : 'first-class'} XI
          <select value={away} onChange={event => setAway(event.currentTarget.value)}>
            {teams.map(team => <option value={team.id} key={team.id} disabled={team.id === home}>{team.name}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Practice pitch
          <select value={pitch} onChange={event => setPitch(event.currentTarget.value)}>
            {['Balanced', 'Green', 'Dry', 'Flat'].map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
    </section>
    <RedBallCalibrationView setup={{ format, ...sides, pitch }} />
  </>;
}

function DevelopmentLab() {
  type DevelopmentFormat = PracticeFormat | RedBallFormat;
  const [format, setFormat] = useState<DevelopmentFormat>(() => {
    const requested = new URLSearchParams(location.search).get('format');
    return requested === 'ODI' || requested === 'TEST' || requested === 'FC' ? requested : 'T20';
  });
  const [batting, setBatting] = useState('northbridge');
  const [bowling, setBowling] = useState('northbridge');
  const [pitch, setPitch] = useState('Balanced');
  const formatPicker = <label className="delivery-lab-field">Practice format
    <select value={format} onChange={event => setFormat(event.currentTarget.value as DevelopmentFormat)}>
      <option value="T20">T20 (20 overs)</option><option value="ODI">ODI (50 overs)</option>
      <option value="FC">First-class (four days)</option><option value="TEST">Test (five days)</option>
    </select>
  </label>;
  if (format === 'TEST' || format === 'FC') return <RedBallDevelopment key={format} format={format} formatPicker={formatPicker} />;
  const lineup = model.getLineup(career, batting, format);
  const opposing = model.getLineup(career, bowling, format);
  const plan = planFor(lineup, pitch);
  const lineupIds = lineup.map(player => player.id);
  const t20Lineup = format === 'T20' ? lineup : model.getLineup(career, batting, 'T20');
  const data: DeliveryLabData = {
    sourceKey: JSON.stringify([format, batting, bowling, pitch]), clubName: 'Engine development',
    squad: model.getSquad(career, batting), format, plan, lineupIds,
    t20Plan: planFor(t20Lineup, pitch), t20LineupIds: t20Lineup.map(player => player.id), pitchLabel: pitch, t20PitchLabel: pitch,
    practice: { format, lineupIds, plan, pitchLabel: pitch },
    opposition: { lineup: opposing, plan: planFor(opposing, pitch) },
  };
  const teamOptions = career.teams.map(team => <option value={team.id} key={team.id}>{team.name}</option>);

  return <>
    <section className="card" aria-label="Development fixture">
      <div className="delivery-batch-inputs">
        {formatPicker}
        <label className="delivery-lab-field">Batting XI
          <select value={batting} onChange={event => setBatting(event.currentTarget.value)}>{teamOptions}</select>
        </label>
        <label className="delivery-lab-field">Bowling XI
          <select value={bowling} onChange={event => setBowling(event.currentTarget.value)}>{teamOptions}</select>
        </label>
        <label className="delivery-lab-field">Practice pitch
          <select value={pitch} onChange={event => setPitch(event.currentTarget.value)}>
            {['Balanced', 'Green', 'Dry', 'Flat'].map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
    </section>
    <DeliveryLab data={data} auditFixture={`${career.teams.find(team => team.id === batting)?.name} vs ${career.teams.find(team => team.id === bowling)?.name}`} />
  </>;
}

createRoot(root).render(<DevelopmentLab />);
