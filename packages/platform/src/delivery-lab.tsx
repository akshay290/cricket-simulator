import { useState } from 'react';
import {
  calculateDelivery, defaultScenario, deliveryBowlingStyle, pitchPresets,
  type DeliveryFormat, type DeliveryMatch, type DeliveryPhase, type DeliveryResult, type DeliveryScenario,
} from './delivery-model';
import { attrLabels } from './squad-workspace';
import { InningsComparison } from './delivery-innings-view';
import type { AttributeGroup, DeliveryLabData, SquadPlayer } from './production-data';
import './delivery-lab.css';

type RatingsGroup = Exclude<keyof DeliveryScenario, 'match'>;
type PitchPreset = keyof typeof pitchPresets;
type Overrides = Partial<Record<RatingsGroup, AttributeGroup>>;
type RatingField = { key: string; label: string; min?: number; max?: number; step?: number; unit?: string };

const formatLabels: Record<DeliveryFormat, string> = { T20: 'T20', ODI: 'One-day', FC: 'First-class', TEST: 'Test' };
const phaseLabels = ['Opening', 'Middle', 'Closing / old ball'];
const intentOptions = ['defensive', 'cautious', 'balanced', 'positive', 'aggressive'] as const;
const fieldOptions = ['balanced', 'attacking', 'boundary'] as const;
const styleLabels = { pace: 'Pace', finger: 'Finger spin', wrist: 'Wrist spin' };
const pitchLabels = { balanced: 'Balanced', green: 'Green', dry: 'Dry turner', flat: 'Flat' };
const ratingTabs: [RatingsGroup, string][] = [
  ['batter', 'Batter'], ['bowler', 'Bowler'], ['pitch', 'Pitch'], ['fielders', 'Fielding'], ['keeper', 'Keeping'],
];
const stateFields: RatingField[] = [
  { key: 'form', label: 'Form', min: 0 },
  { key: 'fatigue', label: 'Starting fatigue', min: 0 },
  { key: 'consistency', label: 'Consistency' },
  { key: 'draw', label: 'Match form variation', min: -6, max: 6, step: .5 },
];
const pitchFields: RatingField[] = [
  { key: 'seam', label: 'Seam assistance' }, { key: 'grip', label: 'Spin grip' }, { key: 'carry', label: 'Carry' },
  { key: 'irregularBounce', label: 'Irregular bounce' }, { key: 'rough', label: 'Surface roughness' },
  { key: 'outfieldSpeed', label: 'Outfield speed' }, { key: 'dew', label: 'Dew' }, { key: 'swingAvailability', label: 'Swing assistance' },
  { key: 'boundaryMetres', label: 'Boundary distance', min: 45, max: 95, unit: ' m' },
  { key: 'wearRate', label: 'Wear rate', max: 2.5, step: .05, unit: '×' },
];
const ratingFields = {
  batter: attrLabels[0].entries.map(([key, label]) => ({ key, label })).concat(stateFields),
  bowler: attrLabels[1].entries.map(([key, label]) => ({ key, label })).concat(stateFields),
  fielders: attrLabels[2].entries.map(([key, label]) => ({ key, label })).concat(stateFields),
  keeper: attrLabels[3].entries.map(([key, label]) => ({ key, label })).concat(stateFields),
  pitch: pitchFields,
};

function finite(value: number | undefined, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function withRatings<T extends Record<keyof T, number>>(base: T, overrides?: AttributeGroup): T {
  const result = { ...base };
  for (const key of Object.keys(base) as (keyof T & string)[]) {
    const rating = overrides?.[key];
    if (typeof rating === 'number' && Number.isFinite(rating)) Object.assign(result, { [key]: rating });
  }
  return result;
}

function playerRatings<T extends Record<keyof T, number>>(
  defaults: T, player: SquadPlayer, group: 'batting' | 'bowling' | 'fielding' | 'keeping',
) {
  return withRatings(defaults, {
    ...player.attributes?.[group],
    form: player.form,
    fatigue: player.fatigue,
    consistency: player.attributes?.consistency,
  });
}

function averageFielders(defaults: DeliveryScenario['fielders'], players: SquadPlayer[]) {
  if (!players.length) return defaults;
  const ratings = players.map(player => playerRatings(defaults, player, 'fielding'));
  const averaged = { ...defaults };
  for (const key of Object.keys(averaged) as (keyof typeof averaged)[]) {
    averaged[key] = ratings.reduce((sum, player) => sum + player[key], 0) / ratings.length;
  }
  return averaged;
}

function pitchPreset(label: string): PitchPreset {
  if (/green|seam/i.test(label)) return 'green';
  if (/dry|turn|dust|spin/i.test(label)) return 'dry';
  if (/flat|hard|bat/i.test(label)) return 'flat';
  return 'balanced';
}

function initialPlayers(data: DeliveryLabData) {
  const players = [...data.squad];
  const lineup = data.lineupIds.map(id => players.find(player => player.id === id)).filter(player => player !== undefined);
  const practiceLineup = (data.practice?.lineupIds ?? data.t20LineupIds).map(id => players.find(player => player.id === id)).filter(player => player !== undefined);
  const preferred = data.opposition?.lineup ?? (practiceLineup.length === 11 ? practiceLineup : players);
  const plan = data.opposition?.plan ?? data.practice?.plan ?? (practiceLineup.length === 11 ? data.t20Plan : data.plan);
  const batter = practiceLineup[0] ?? lineup[0] ?? players.sort((a, b) => finite(b.batting, 0) - finite(a.batting, 0))[0];
  const bowlingChoices = preferred.filter(player => player.id !== batter?.id);
  const bowler = plan.bowlers?.map(id => bowlingChoices.find(player => player.id === id)).find(Boolean)
    ?? bowlingChoices.sort((a, b) => finite(b.bowling, 0) - finite(a.bowling, 0))[0];
  const keeper = preferred.find(player => player.id === plan.keeperId && player.id !== bowler?.id)
    ?? preferred.filter(player => player.id !== bowler?.id).sort((a, b) => finite(b.keeping, 0) - finite(a.keeping, 0))[0];
  return { batter, bowler, keeper, lineup, practiceLineup };
}

function PlayerSelect({ label, players, value, excluded, allowAverage, onChange }: {
  label: string;
  players: SquadPlayer[];
  value: string;
  excluded?: string;
  allowAverage?: boolean;
  onChange: (id: string) => void;
}) {
  return <label className="delivery-lab-field">
    <span>{label}</span>
    <select value={value} onChange={event => onChange(event.currentTarget.value)}>
      {allowAverage && <option value="">Use the XI average</option>}
      {players.map(player => <option key={player.id} value={player.id} disabled={player.id === excluded}>
        {player.name}{player.role ? ' · ' + player.role : ''}
      </option>)}
    </select>
  </label>;
}

function PlayerRatings({ player, group, keys, current }: {
  player: SquadPlayer; group: 'batting' | 'bowling'; keys: string[]; current: AttributeGroup;
}) {
  const ratings = player.attributes?.[group];
  function value(key: string, original?: number) {
    const edited = current[key];
    if (original === undefined) return edited ?? '—';
    return edited !== undefined && original !== edited ? `${original} → ${edited}` : original;
  }
  return <div className="delivery-lab-player-ratings">
    <dl className="delivery-lab-rating-glance" aria-label={player.name + ' key ' + group + ' ratings'}>
      {attrLabels.find(item => item.group === group)?.entries.filter(([key]) => keys.includes(key)).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{value(key, ratings?.[key] ?? player[group])}<small> / 100</small></dd></div>)}
    </dl>
    <details>
      <summary>All ratings for {player.name}</summary>
      {attrLabels.map(category => <div className="delivery-lab-profile-group" key={category.group}>
        <h4>{category.title}</h4>
        <dl>{category.entries.map(([key, label]) => {
          const original = player.attributes?.[category.group]?.[key] ?? player[category.group];
          return <div key={key}><dt>{label}</dt><dd>{category.group === group ? value(key, original) : original ?? '—'}</dd></div>;
        })}</dl>
      </div>)}
      <div className="delivery-lab-profile-group">
        <h4>Match condition</h4>
        <dl>{[
          ['form', 'Form', player.form], ['fatigue', 'Starting fatigue', player.fatigue],
          ['consistency', 'Consistency', player.attributes?.consistency],
        ].map(([key, label, original]) => <div key={key}><dt>{label}</dt><dd>{value(String(key), typeof original === 'number' ? original : undefined)}</dd></div>)}</dl>
      </div>
    </details>
  </div>;
}

function RatingSlider({ field, before, after, onChange, group }: {
  field: RatingField; before: number; after: number; onChange: (value: number) => void; group: RatingsGroup;
}) {
  const format = (value: number) => Number(value.toFixed(2)) + (field.unit ?? '');
  return <label className="delivery-lab-field delivery-lab-slider">
    <span><span>{field.label}</span> <output>{format(after)}</output></span>
    <input type="range" aria-label={field.label} min={field.min ?? (group === 'pitch' ? 0 : 1)}
      max={field.max ?? 100} step={field.step ?? 1} value={after}
      onChange={event => onChange(event.currentTarget.valueAsNumber)} />
    {Math.abs(after - before) > .001 && <small>Original {format(before)}</small>}
  </label>;
}

function Metric({ label, before, after, units }: { label: string; before: number; after: number; units: string }) {
  const difference = after - before;
  const delta = Math.abs(difference) >= .005 ? (difference > 0 ? '+' : '−') + Math.abs(difference).toFixed(2) + ' ' + units : 'No change';
  return <div className="delivery-lab-metric" role="group" aria-label={label}>
    <h3>{label}</h3>
    <div className="delivery-lab-comparison">
      <div><span>Before</span><strong>{before.toFixed(2)}</strong></div>
      <span aria-hidden="true">→</span>
      <div><span>After</span><strong>{after.toFixed(2)}</strong></div>
    </div>
    <small>{delta}</small>
  </div>;
}

function OutcomeDetails({ before, after }: { before: DeliveryResult; after: DeliveryResult }) {
  const outcomes = [
    ['Dot ball', before.legalRows.dot, after.legalRows.dot],
    ['1 run', before.legalRows.r1, after.legalRows.r1],
    ['2 runs', before.legalRows.r2, after.legalRows.r2],
    ['3 runs', before.legalRows.r3, after.legalRows.r3],
    ['Four', before.legalRows.r4, after.legalRows.r4],
    ['Six', before.legalRows.r6, after.legalRows.r6],
    ['Bye or leg bye', before.legalRows.bye + before.legalRows.legBye, after.legalRows.bye + after.legalRows.legBye],
    ['Wicket', before.dismissals, after.dismissals],
  ] as const;
  const extras = [['Wide', before.wide, after.wide], ['No-ball', before.noBall, after.noBall]] as const;
  const percent = (value: number) => (value * 100).toFixed(2) + '%';
  return <details className="card delivery-lab-details">
    <summary>See every ball outcome</summary>
    <div className="table-wrap">
      <table className="delivery-lab-table">
        <thead><tr><th scope="col">Outcome</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
        <tbody>
          <tr><th scope="rowgroup" colSpan={3}>Per legal ball</th></tr>
          {outcomes.map(([label, start, end]) => <tr key={label}>
            <th scope="row">{label}</th><td>{percent(start)}</td><td>{percent(end)}</td>
          </tr>)}
        </tbody>
        <tbody>
          <tr><th scope="rowgroup" colSpan={3}>Per attempted ball</th></tr>
          {extras.map(([label, start, end]) => <tr key={label}>
            <th scope="row">{label}</th><td>{percent(start)}</td><td>{percent(end)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </details>;
}

export function DeliveryLab({ data, auditFixture }: { data: DeliveryLabData; auditFixture?: string }) {
  const { batter: initialBatter, bowler: initialBowler, keeper: initialKeeper, lineup, practiceLineup } = initialPlayers(data);
  const practiceFormat = data.practice?.format ?? 'T20';
  const fieldingSquad = data.opposition?.lineup ?? data.squad;
  const [sourceKey, setSourceKey] = useState(data.sourceKey);
  const [batterId, setBatterId] = useState(initialBatter?.id);
  const [bowlerId, setBowlerId] = useState(initialBowler?.id);
  const [keeperId, setKeeperId] = useState(initialKeeper?.id);
  const [fielderId, setFielderId] = useState('');
  const [format, setFormat] = useState<DeliveryFormat>(data.format);
  const [phase, setPhase] = useState<DeliveryPhase>(1);
  const [ratings, setRatings] = useState<Overrides>({});
  const [matchEdits, setMatchEdits] = useState<Partial<DeliveryMatch>>({});
  const [activeGroup, setActiveGroup] = useState<RatingsGroup>('batter');
  const [experiment, setExperiment] = useState<'defence' | 'accuracy' | 'green' | 'custom'>();
  const batter = data.squad.find(player => player.id === batterId) ?? initialBatter;
  const bowler = fieldingSquad.find(player => player.id === bowlerId && player.id !== batter?.id)
    ?? fieldingSquad.find(player => player.id === initialBowler?.id && player.id !== batter?.id)
    ?? fieldingSquad.find(player => player.id !== batter?.id);
  const keeper = fieldingSquad.find(player => player.id === keeperId && player.id !== bowler?.id)
    ?? fieldingSquad.find(player => player.id === initialKeeper?.id && player.id !== bowler?.id)
    ?? fieldingSquad.find(player => player.id !== bowler?.id);
  const fielder = fieldingSquad.find(player => player.id === fielderId);
  if (sourceKey !== data.sourceKey) {
    setSourceKey(data.sourceKey);
    setBatterId(initialBatter?.id);
    setBowlerId(initialBowler?.id);
    setKeeperId(initialKeeper?.id);
    setFielderId('');
    setFormat(data.format);
    setRatings({});
    setMatchEdits({});
    setExperiment(undefined);
  }
  const title = <div className="page-header">
    <div><p className="eyebrow">{data.clubName}</p><h1>Delivery Lab</h1>
      <p className="page-description">Test player matchups and calibrate the engine in a development sandbox.</p></div>
    {data.backHref && <a className="button secondary" href={data.backHref}>Back to squad</a>}
  </div>;
  if (!batter || !bowler || !keeper) return <div className="delivery-lab">
    {title}<section className="card"><p>You need at least two squad players to test a matchup.</p></section>
  </div>;

  const baseline = defaultScenario();
  const plannedIntent = data.plan.intent?.toLowerCase();
  baseline.match = {
    ...baseline.match, format, phase,
    style: deliveryBowlingStyle(bowler.style || bowler.bowlingStyle),
    intent: intentOptions.find(intent => intent === plannedIntent) ?? 'balanced',
    field: fieldOptions.find(field => field === (data.opposition?.plan ?? data.plan).fieldPreset) ?? 'balanced',
  };
  baseline.batter = playerRatings(baseline.batter, batter, 'batting');
  baseline.bowler = playerRatings(baseline.bowler, bowler, 'bowling');
  baseline.keeper = playerRatings(baseline.keeper, keeper, 'keeping');
  baseline.fielders = fielder ? playerRatings(baseline.fielders, fielder, 'fielding')
    : averageFielders(baseline.fielders, (data.opposition?.lineup ?? (lineup.length ? lineup : data.squad))
      .filter(player => player.id !== bowler.id && player.id !== keeper.id));
  baseline.pitch = withRatings(pitchPresets[pitchPreset(data.pitchLabel ?? data.plan.pitch)], data.pitchProfile);
  const scenario: DeliveryScenario = {
    match: { ...baseline.match, ...matchEdits },
    batter: withRatings(baseline.batter, ratings.batter),
    bowler: withRatings(baseline.bowler, ratings.bowler),
    fielders: withRatings(baseline.fielders, ratings.fielders),
    keeper: withRatings(baseline.keeper, ratings.keeper),
    pitch: withRatings(baseline.pitch, ratings.pitch),
  };
  const before = calculateDelivery(baseline);
  const after = calculateDelivery(scenario);
  const hasChange = Object.keys(ratings).length > 0 || Object.keys(matchEdits).length > 0;
  const redBall = format === 'FC' || format === 'TEST';
  const baselineRatings: Record<string, number> = { ...baseline[activeGroup] };
  const trialRatings: Record<string, number> = { ...scenario[activeGroup] };
  const matchupSkill = scenario.match.style === 'pace' ? 'vsPace' : scenario.match.style === 'finger' ? 'vsFingerSpin' : 'vsWristSpin';
  const practicePitchLabel = data.practice?.pitchLabel ?? data.t20PitchLabel;
  const practicePitch = withRatings(pitchPresets[pitchPreset(practicePitchLabel)], data.practice ? undefined : data.t20PitchProfile);

  function reset() {
    setRatings({});
    setMatchEdits({});
    setExperiment(undefined);
  }

  function quick(kind: 'defence' | 'accuracy' | 'green') {
    setMatchEdits({});
    setExperiment(kind);
    if (kind === 'green') setRatings({ pitch: {
      seam: pitchPresets.green.seam, grip: pitchPresets.green.grip, carry: pitchPresets.green.carry,
      irregularBounce: pitchPresets.green.irregularBounce, rough: pitchPresets.green.rough,
      swingAvailability: pitchPresets.green.swingAvailability, wearRate: pitchPresets.green.wearRate,
    } });
    else if (kind === 'defence') setRatings({ batter: { defence: Math.min(100, baseline.batter.defence + 10) } });
    else setRatings({ bowler: { accuracy: Math.min(100, baseline.bowler.accuracy + 10) } });
  }

  function setRating(group: RatingsGroup, key: string, value: number) {
    if (!Number.isFinite(value)) return;
    setRatings(current => ({ ...current, [group]: { ...current[group], [key]: value } }));
    setExperiment('custom');
  }

  function setMatch<K extends keyof DeliveryMatch>(key: K, value: DeliveryMatch[K]) {
    setMatchEdits(current => ({ ...current, [key]: value }));
    setExperiment('custom');
  }

  function selectFormat(value: DeliveryFormat) {
    setFormat(value);
    setMatchEdits(current => {
      const next = { ...current };
      if (value === 'FC' || value === 'TEST') delete next.freeHit;
      if (value === 'FC' && next.day === 5) next.day = 4;
      return next;
    });
  }

  const experimentLabel = experiment === 'defence' ? `Defence ${baseline.batter.defence} → ${scenario.batter.defence}`
    : experiment === 'accuracy' ? `Accuracy ${baseline.bowler.accuracy} → ${scenario.bowler.accuracy}`
    : experiment === 'green' ? 'Green pitch applied'
    : experiment === 'custom' ? 'Custom changes applied' : 'Saved ratings loaded. Choose a test to compare.';

  return <div className="delivery-lab">
    {title}
    <div className="delivery-lab-layout">
      <section className="card delivery-lab-setup" aria-labelledby="delivery-setup-title">
        <h2 id="delivery-setup-title">Pick your matchup</h2>
        <div className="delivery-lab-player-pair">
          <div>
            <PlayerSelect label="Batter" players={data.squad} value={batter.id} excluded={bowler.id}
              onChange={id => { setBatterId(id); reset(); }} />
            <PlayerRatings player={batter} group="batting" keys={['defence', 'timing', matchupSkill]} current={{ ...scenario.batter }} />
          </div>
          <div>
            <PlayerSelect label="Bowler" players={fieldingSquad} value={bowler.id} excluded={batter.id}
              onChange={id => { setBowlerId(id); reset(); }} />
            <PlayerRatings player={bowler} group="bowling" keys={['accuracy', 'stamina', scenario.match.style === 'pace' ? 'seam' : 'turn']}
              current={{ ...scenario.bowler }} />
          </div>
        </div>
        <p className="subtle delivery-lab-context">{formatLabels[format]} · {phaseLabels[phase]} · {styleLabels[scenario.match.style]} bowling</p>
        <div className="delivery-lab-quick">
          <div className="section-header">
            <h3>Try a change</h3>
            <button type="button" className="button secondary button-small" disabled={!hasChange} onClick={reset}>Reset changes</button>
          </div>
          <p className="subtle">Each button starts a fresh test from your saved settings.</p>
          <div className="delivery-lab-quick-options">
            <button type="button" className={experiment === 'defence' ? 'primary' : 'secondary'} aria-pressed={experiment === 'defence'}
              aria-label="+10 batter defence" onClick={() => quick('defence')}>
              <strong>+10 batter defence</strong><span>{baseline.batter.defence} → {Math.min(100, baseline.batter.defence + 10)} / 100</span>
            </button>
            <button type="button" className={experiment === 'accuracy' ? 'primary' : 'secondary'} aria-pressed={experiment === 'accuracy'}
              aria-label="+10 bowler accuracy" onClick={() => quick('accuracy')}>
              <strong>+10 bowler accuracy</strong><span>{baseline.bowler.accuracy} → {Math.min(100, baseline.bowler.accuracy + 10)} / 100</span>
            </button>
            <button type="button" className={experiment === 'green' ? 'primary' : 'secondary'} aria-pressed={experiment === 'green'}
              aria-label="Green pitch" onClick={() => quick('green')}>
              <strong>Green pitch</strong><span>Seam assistance {baseline.pitch.seam} → {pitchPresets.green.seam} / 100</span>
            </button>
          </div>
        </div>
      </section>
      <InningsComparison squad={data.opposition ? [...data.squad, ...fieldingSquad] : data.squad} backHref={data.backHref} auditFixture={auditFixture} inputs={{
        format: practiceFormat, lineup: practiceLineup, plan: data.practice?.plan ?? data.t20Plan,
        opposition: data.opposition, pitch: practicePitch, pitchLabel: practicePitchLabel,
        batterId: batter.id, bowlerId: bowler.id, keeperId: keeper.id, fielderId: fielder?.id,
        ratings, matchEdits: { intent: matchEdits.intent, field: matchEdits.field, style: matchEdits.style },
      }} />
    </div>
    <section className="card delivery-lab-results" aria-labelledby="delivery-results-title" aria-live="polite">
      <h2 id="delivery-results-title">Single-delivery estimates</h2>
      <p className="subtle">{experimentLabel}</p>
      <div className="delivery-lab-metrics">
        <Metric label="Team runs per over" before={before.teamRuns * .06} after={after.teamRuns * .06} units="runs" />
        <Metric label="Wickets per 100 legal balls" before={before.wicketsOnAttempts / before.legal * 100}
          after={after.wicketsOnAttempts / after.legal * 100} units="wickets" />
      </div>
      <p className="subtle delivery-lab-context">Runs include extras. These are expected rates for this matchup.</p>
    </section>
    <details className="card delivery-lab-details">
      <summary>Edit ratings and conditions</summary>
      <p className="subtle">Move a slider to see the result above. The original rating is shown beside each edited value.</p>
      <div className="delivery-lab-format">
        <label className="delivery-lab-field">Format
          <select value={format} onChange={event => selectFormat(event.currentTarget.value as DeliveryFormat)}>
            {Object.entries(formatLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Phase
          <select value={phase} onChange={event => setPhase(Number(event.currentTarget.value) as DeliveryPhase)}>
            {phaseLabels.map((label, value) => <option key={label} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Batting intent
          <select value={scenario.match.intent} onChange={event => setMatch('intent', event.currentTarget.value as DeliveryMatch['intent'])}>
            {intentOptions.map(label => <option key={label} value={label}>{label[0].toUpperCase() + label.slice(1)}</option>)}
          </select>
        </label>
        <label className="delivery-lab-field">Field setting
          <select value={scenario.match.field} onChange={event => setMatch('field', event.currentTarget.value as DeliveryMatch['field'])}>
            <option value="balanced">Balanced</option><option value="attacking">Attacking</option><option value="boundary">Protect the boundary</option>
          </select>
        </label>
        {redBall && <label className="delivery-lab-field">Match day
          <select value={scenario.match.day} onChange={event => setMatch('day', Number(event.currentTarget.value))}>
            {Array.from({ length: format === 'FC' ? 4 : 5 }, (_, day) => <option key={day} value={day + 1}>{day + 1}</option>)}
          </select>
        </label>}
        {!redBall && <label className="delivery-lab-field">Free hit
          <select value={scenario.match.freeHit} onChange={event => setMatch('freeHit', event.currentTarget.value === 'yes' ? 'yes' : 'no')}>
            <option value="no">No</option><option value="yes">Yes</option>
          </select>
        </label>}
        <RatingSlider field={{ key: 'target', label: 'Runs to win (0 = no target)', min: 0, max: 250 }} group="batter"
          before={0} after={scenario.match.target} onChange={value => setMatch('target', value)} />
      </div>
      <div className="tabs delivery-lab-tabs" aria-label="Ratings to edit">
        {ratingTabs.map(([group, label]) => <button type="button" key={group} className={activeGroup === group ? 'active' : ''}
          aria-pressed={activeGroup === group} onClick={() => setActiveGroup(group)}>{label}</button>)}
      </div>
      {activeGroup === 'pitch' && <div className="delivery-lab-pitch-choice">
        <span>Pitch presets</span>
        <div className="actions">
          <button type="button" onClick={() => {
            setRatings(({ pitch: _pitch, ...rest }) => rest);
            setExperiment('custom');
          }}>Fixture pitch</button>
          {Object.entries(pitchLabels).map(([key, label]) => <button key={key} type="button" onClick={() => {
            setRatings(current => ({ ...current, pitch: pitchPresets[key as PitchPreset] }));
            setExperiment('custom');
          }}>{label}</button>)}
        </div>
      </div>}
      {activeGroup === 'keeper' && <PlayerSelect label="Wicketkeeper" players={fieldingSquad} value={keeper.id} excluded={bowler.id}
        onChange={id => { setKeeperId(id); reset(); }} />}
      {activeGroup === 'fielders' && <PlayerSelect label="Outfield ratings" allowAverage players={fieldingSquad} value={fielder?.id ?? ''}
        onChange={id => { setFielderId(id); reset(); }} />}
      {activeGroup === 'bowler' && <div className="delivery-lab-format">
        <label className="delivery-lab-field">Bowling style
          <select value={scenario.match.style} onChange={event => setMatch('style', event.currentTarget.value as DeliveryMatch['style'])}>
            {Object.entries(styleLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        <RatingSlider field={{ key: 'prior', label: 'Balls bowled so far', min: 0, max: 90 }} group="bowler"
          before={0} after={scenario.match.prior} onChange={value => setMatch('prior', value)} />
      </div>}
      <div className="delivery-lab-slider-grid">
        {ratingFields[activeGroup].map(field => <RatingSlider key={field.key} field={field} group={activeGroup}
          before={baselineRatings[field.key]} after={trialRatings[field.key]}
          onChange={value => setRating(activeGroup, field.key, value)} />)}
      </div>
      {activeGroup === 'bowler' && <p className="subtle">Stamina changes how quickly the bowler tires. Increase balls bowled to test it.</p>}
    </details>
    <OutcomeDetails before={before} after={after} />
  </div>;
}
