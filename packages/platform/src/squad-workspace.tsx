import { Fragment, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { currency, formats, grade, type AttributeGroup, type MatchFormat, type PlayerAttributes, type ProductionData, type SquadPlayer } from './production-data';
import { T20EngineTrial } from './t20-engine-trial';

export const attrLabels: { title: string; group: keyof Omit<PlayerAttributes, 'consistency'>; entries: [key: string, label: string][] }[] = [
  { title: 'Batting', group: 'batting', entries: [
    ['defence', 'Defence'], ['timing', 'Timing'], ['judgement', 'Judgement'], ['placement', 'Placement'],
    ['power', 'Power'], ['vsPace', 'Pace technique'], ['vsFingerSpin', 'Finger-spin technique'],
    ['vsWristSpin', 'Wrist-spin technique'], ['runningSpeed', 'Running speed'], ['runningJudgement', 'Running judgement'],
  ] },
  { title: 'Bowling', group: 'bowling', entries: [
    ['accuracy', 'Accuracy'], ['frontFootDiscipline', 'Front-foot discipline'], ['speed', 'Speed'],
    ['seam', 'Seam'], ['swing', 'Swing'], ['bounce', 'Bounce'], ['turn', 'Turn'], ['drift', 'Drift'],
    ['dip', 'Dip'], ['flight', 'Flight'], ['deception', 'Deception'], ['stamina', 'Stamina'],
  ] },
  { title: 'Fielding', group: 'fielding', entries: [
    ['catching', 'Catching'], ['range', 'Range'], ['groundFielding', 'Ground fielding'],
    ['throwing', 'Throwing'], ['anticipation', 'Anticipation'],
  ] },
  { title: 'Keeping', group: 'keeping', entries: [
    ['takesPace', 'Pace takes'], ['takesSpin', 'Spin takes'], ['reactions', 'Reactions'],
    ['stumping', 'Stumping'], ['standingUp', 'Standing up'],
  ] },
];

type SquadRow = { player: SquadPlayer; attributes: PlayerAttributes; xi: number | null };
type SortKey = 'name' | 'role' | 'xi' | 'pace' | 'spin' | 'control' | 'catch' | 'keep' | 'fatigue' | 'wage';

const intentOptions = ['Defensive', 'Cautious', 'Balanced', 'Positive', 'Aggressive'].map(value => [value, value] as const);
const pitchOptions = ['Balanced', 'Green', 'Dry', 'Flat'].map(value => [value, value] as const);
const fieldPresets = [['balanced', 'Balanced'], ['attacking', 'Attacking'], ['boundary', 'Boundary protection']] as const;
const formatsForSquad: MatchFormat[] = ['FC', 'T20', 'ODI'];

function legacyEngine() {
  return (window as Window & { CricketEngine?: { resolvePlayerAttributes?: (player: SquadPlayer) => PlayerAttributes } }).CricketEngine;
}

function finite(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function skill(group: AttributeGroup | undefined, key: string, fallback?: number) {
  return finite(group?.[key]) ?? finite(fallback);
}

function average(first: number | null, second: number | null) {
  return first === null || second === null ? first ?? second : (first + second) / 2;
}

function tableValue(row: SquadRow, key: SortKey): string | number | null {
  const { player, attributes, xi } = row;
  switch (key) {
    case 'xi': return xi;
    case 'name': return player.name;
    case 'role': return player.role;
    case 'pace': return skill(attributes.batting, 'vsPace', player.batting);
    case 'spin': return average(skill(attributes.batting, 'vsFingerSpin', player.batting), skill(attributes.batting, 'vsWristSpin', player.batting));
    case 'control': return skill(attributes.bowling, 'accuracy', player.bowling);
    case 'catch': return skill(attributes.fielding, 'catching', player.fielding);
    case 'keep': return average(skill(attributes.keeping, 'takesPace', player.keeping), skill(attributes.keeping, 'takesSpin', player.keeping));
    case 'fatigue': return finite(player.fatigue);
    case 'wage': return finite(player.wage);
  }
}

const columns: { key: SortKey; label: string; short?: string }[] = [
  { key: 'xi', label: 'XI order', short: 'XI' },
  { key: 'name', label: 'Player' },
  { key: 'role', label: 'Role' },
  { key: 'pace', label: 'Batting vs pace', short: 'Vs pace' },
  { key: 'spin', label: 'Batting vs spin', short: 'Vs spin' },
  { key: 'control', label: 'Bowling accuracy', short: 'Accuracy' },
  { key: 'catch', label: 'Catching' },
  { key: 'keep', label: 'Keeping takes', short: 'Keeping' },
  { key: 'fatigue', label: 'Fatigue' },
  { key: 'wage', label: 'Round wage', short: 'Wage' },
];

function AmountCell({ row, sortKey }: { row: SquadRow; sortKey: SortKey }) {
  const value = tableValue(row, sortKey);
  if (typeof value !== 'number') return <td className="production-number">—</td>;
  if (sortKey === 'wage') return <td className="production-number">{currency(value)}</td>;
  return <td className="production-number">{grade(value)}{sortKey === 'fatigue' ? '%' : ''}</td>;
}

export function ActionButton({ command, value, disabled, tone = 'secondary', label, children }: {
  command: string;
  value?: string;
  disabled?: boolean;
  tone?: 'primary' | 'secondary' | 'ghost';
  label?: string;
  children: ReactNode;
}) {
  return <button type="button" className={`button ${tone}`} data-action={command} data-value={value}
    disabled={disabled} aria-label={label}>{children}</button>;
}

export function LegacyField({ input, label, value, options, disabled }: {
  input: string;
  label: string;
  value: string;
  options: ReadonlyArray<readonly [string, string]>;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select key={`${input}:${value}`} data-input={input} defaultValue={value} disabled={disabled}>
        {options.map(([option, name]) => <option value={option} key={option}>{name}</option>)}
      </select>
    </label>
  );
}

const surfaceGrades: [key: string, label: string, unit?: string][] = [
  ['seam', 'Seam movement'], ['grip', 'Grip for spin'], ['carry', 'Carry'], ['irregularBounce', 'Variable bounce'],
  ['rough', 'Rough'], ['swingAvailability', 'Swing conditions'], ['outfieldSpeed', 'Outfield pace'],
  ['boundaryMetres', 'Boundary', ' m'], ['dew', 'Dew'], ['wearRate', 'Wear rate', '×'],
];

export function SurfaceReport({ profile, pitch }: { profile: ProductionData['pitchProfile']; pitch: string }) {
  const fields = surfaceGrades.filter(([key]) => finite(profile?.[key]) !== null);
  return (
    <section className="card production-surface">
      <div className="section-header">
        <div><h2>Pitch and ground</h2><p className="subtle">Conditions for the selected preparation or upcoming ground.</p></div>
        <span className="badge">{pitch}</span>
      </div>
      {fields.length
        ? <dl className="production-stat-list">{fields.map(([key, label, unit]) =>
          <div key={key}><dt>{label}</dt><dd>{unit === '×' ? profile?.[key]?.toFixed(2) : grade(profile?.[key])}{unit}</dd></div>)}</dl>
        : <p className="subtle">The match centre will show the pitch report before play.</p>}
    </section>
  );
}

function PlayerDetail({ row, showCareerProfile }: { row: SquadRow; showCareerProfile: boolean }) {
  const { player, attributes } = row;
  return (
    <div className="production-player-detail">
      <div className="production-detail-title">
        <h3>{player.name} · Player attributes</h3>
        <p className="subtle">
          {[typeof player.age === 'number' ? `Age ${player.age}` : null, player.battingHand ?? player.hand,
            player.bowlingStyle ?? player.style, Number.isFinite(player.fitness) ? `Fitness ${player.fitness}%` : null,
            Number.isFinite(player.form) ? `Form ${grade(player.form)}` : null,
            Number.isFinite(attributes.consistency) ? `Consistency ${grade(attributes.consistency)}` : null]
            .filter(Boolean).join(' · ')}
        </p>
        {showCareerProfile && <a href={`#player/${encodeURIComponent(player.id)}`}>Open career profile</a>}
      </div>
      <div className="production-attribute-groups">
        {attrLabels.map(({ title, group, entries }) => {
          const fields = entries.filter(([key]) => finite(attributes[group]?.[key]) !== null);
          return (
            <section key={group} aria-label={`${player.name} ${title.toLowerCase()} attributes`}>
              <h4>{title}</h4>
              {fields.length
                ? <dl className="production-attributes">{fields.map(([key, label]) =>
                  <div key={key}><dt>{label}</dt><dd>{grade(attributes[group]?.[key])}</dd></div>)}</dl>
                : <p className="subtle">Overall grade {grade(player[group])}</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function SquadWorkspace({ data }: { data: ProductionData }) {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [selection, setSelection] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; direction: 'ascending' | 'descending' }>({ key: 'xi', direction: 'ascending' });
  const { squad, lineupIds, plan, squadFormat } = data;
  const availableFormats = data.allowedFormats ?? formatsForSquad;
  const tableRegion = useRef<HTMLDivElement>(null);
  const lastSelection = useRef<{ control: HTMLButtonElement; playerId: string } | null>(null);
  useLayoutEffect(() => {
    const previous = lastSelection.current;
    lastSelection.current = null;
    if (!previous || previous.control.isConnected && !previous.control.disabled) return;
    const player = [...(tableRegion.current?.querySelectorAll<HTMLButtonElement>('button[data-squad-player]') ?? [])]
      .find(button => button.dataset.squadPlayer === previous.playerId);
    (player ?? tableRegion.current)?.focus({ preventScroll: true });
  }, [lineupIds]);
  const phase = data.week?.phase.toUpperCase();
  const locked = data.fixture?.format === squadFormat && (phase === 'ORDERS_LOCKED' || phase === 'LOCKED'
    || phase === 'LIVE' || phase === 'AUTOPLAY' || phase === 'FINAL' || !!data.match);
  const matching = useMemo(() => {
    const index = new Map(lineupIds.map((id, position) => [id, position + 1]));
    const query = search.trim().toLocaleLowerCase();
    const resolve = legacyEngine()?.resolvePlayerAttributes;
    return squad.filter(player => (!role || player.role === role)
      && (selection !== 'xi' || index.has(player.id)) && (selection !== 'reserves' || !index.has(player.id))
      && (!query || `${player.name} ${player.role} ${player.bowlingStyle ?? player.style ?? ''}`.toLocaleLowerCase().includes(query)))
      .map(player => ({ player, attributes: resolve?.(player) ?? player.attributes ?? {}, xi: index.get(player.id) ?? null }))
      .sort((left, right) => {
        const a = tableValue(left, sort.key);
        const b = tableValue(right, sort.key);
        const tie = left.player.name.localeCompare(right.player.name) || left.player.id.localeCompare(right.player.id);
        if (a === null && b === null) return tie;
        if (a === null) return 1;
        if (b === null) return -1;
        const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
        return comparison * (sort.direction === 'ascending' ? 1 : -1) || tie;
      });
  }, [lineupIds, role, search, selection, sort, squad]);
  const playerById = new Map(squad.map(player => [player.id, player]));
  const roles = [...new Set(squad.map(player => player.role))].sort();
  const selected = lineupIds.map(id => playerById.get(id)).filter((player): player is SquadPlayer => !!player);
  const selectedOptions = selected.map(player => [player.id, player.name] as const);

  function changeSort(key: SortKey) {
    setSort(current => ({
      key,
      direction: current.key === key && current.direction === 'ascending' ? 'descending' : 'ascending',
    }));
  }

  function rememberSelection(event: MouseEvent<HTMLDivElement>) {
    const control = (event.target as Element).closest<HTMLButtonElement>('button[data-action^="xi-"]');
    if (control?.dataset.value && document.activeElement === control) {
      lastSelection.current = { control, playerId: control.dataset.value };
    }
  }

  return (
    <>
      <div className="page-header">
        <div><p className="eyebrow">Team selection</p><h1>Squad &amp; XI</h1>
          <p className="page-description">{availableFormats.length === 1 ? 'Choose your T20 batting order, wicketkeeper and bowling priorities.'
            : 'Compare player attributes, select a batting order and set your format-specific match orders.'}</p></div>
        <div className="actions">
          {data.leagueHref && <a className="button secondary" href={data.leagueHref}>League overview</a>}
          {import.meta.env.DEV && <a className="button secondary" href={data.leagueHref ? data.leagueHref + '/delivery-lab' : '#delivery-lab'}>Delivery Lab</a>}
          <a className="button primary" href={data.matchHref ?? '#matchweek'}>{data.matchHref ? 'Match centre' : 'Matchweek'}</a>
        </div>
      </div>
      {availableFormats.length > 1 && <div className="tabs" aria-label="Squad format">
        {availableFormats.map(format =>
          <button type="button" className={format === squadFormat ? 'active' : ''} aria-pressed={format === squadFormat}
            data-action="squad-format" data-value={format} key={format}>{formats[format]}</button>)}
      </div>}
      {squadFormat === 'T20' && <T20EngineTrial key={data.leagueHref ?? data.club.name} clubName={data.club.name}
        lineup={selected} plan={plan} pitch={data.pitchLabel ?? plan.pitch} pitchProfile={data.pitchProfile} />}
      <section className="card">
        <div className="section-header">
          <div><h2>Playing XI and reserves</h2><p className="subtle" aria-live="polite">{selected.length} of 11 places selected for {formats[squadFormat]}.</p></div>
          <ActionButton command="auto-xi" disabled={locked}>Assistant selection</ActionButton>
        </div>
        {locked && <p className="production-note">The {formats[squadFormat]} orders are locked for this fixture.</p>}
        <div className="production-table-tools">
          <label className="field"><span>Find a player</span>
            <input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} placeholder="Name, role or bowling style" /></label>
          <label className="field"><span>Role</span><select value={role} onChange={event => setRole(event.currentTarget.value)}>
            <option value="">All roles</option>{roles.map(value => <option value={value} key={value}>{value}</option>)}</select></label>
          <label className="field"><span>Selection</span><select value={selection} onChange={event => setSelection(event.currentTarget.value)}>
            <option value="">All players</option><option value="xi">Playing XI</option><option value="reserves">Reserves</option></select></label>
        </div>
        <p className="subtle production-table-count" aria-live="polite">{matching.length} of {squad.length} players shown</p>
        {matching.length > 0
          ? <div className="table-wrap production-table-scroll" role="region" aria-label="Squad attributes and selections"
              tabIndex={0} ref={tableRegion} onClickCapture={rememberSelection}>
              <table className="production-squad-table">
                <caption className="production-sr-only">{formats[squadFormat]} squad, attributes and playing XI</caption>
                <thead><tr>
                  {columns.map(column => <th key={column.key} scope="col" aria-sort={sort.key === column.key ? sort.direction : undefined}>
                    <button type="button" className="production-sort" aria-label={`Sort by ${column.label.toLowerCase()}`} onClick={() => changeSort(column.key)}>
                      {column.short ?? column.label}<span aria-hidden="true">{sort.key !== column.key ? '↕' : sort.direction === 'ascending' ? '↑' : '↓'}</span>
                    </button>
                  </th>)}
                  <th scope="col">Selection</th>
                </tr></thead>
                <tbody>{matching.map(row => {
                  const { player, xi } = row;
                  const open = expanded === player.id;
                  const detailId = `production-attributes-${player.id}`;
                  return <Fragment key={player.id}>
                    <tr className={xi !== null ? 'highlight-row' : undefined}>
                      <td className="production-number">{xi ?? '—'}</td>
                      <th scope="row"><button type="button" className="production-player-name" data-squad-player={player.id} aria-expanded={open} aria-controls={detailId}
                        onClick={() => setExpanded(open ? null : player.id)}>{player.name}</button>
                        {(player.bowlingStyle || player.style) && <small className="production-player-style">{player.bowlingStyle ?? player.style}</small>}
                      </th>
                      <td>{player.role}{player.available === false && <small className="production-player-style">Unavailable</small>}</td>
                      {(['pace', 'spin', 'control', 'catch', 'keep', 'fatigue', 'wage'] as const).map(sortKey => <AmountCell row={row} sortKey={sortKey} key={sortKey} />)}
                      <td><div className="actions compact-actions production-roster-actions">
                        {xi === null
                          ? <ActionButton command="xi-add" value={player.id} disabled={locked || selected.length >= 11 || player.available === false}
                              label={`Select ${player.name}`}>Select</ActionButton>
                          : <>
                              <ActionButton command="xi-up" value={player.id} disabled={locked || xi === 1} tone="ghost"
                                label={`Move ${player.name} up the batting order`}>↑</ActionButton>
                              <ActionButton command="xi-down" value={player.id} disabled={locked || xi === selected.length} tone="ghost"
                                label={`Move ${player.name} down the batting order`}>↓</ActionButton>
                              <ActionButton command="xi-remove" value={player.id} disabled={locked} tone="ghost"
                                label={`Remove ${player.name} from the XI`}>Remove</ActionButton>
                            </>}
                      </div></td>
                    </tr>
                    <tr id={detailId} hidden={!open} className="production-detail-row">
                      <td colSpan={columns.length + 1}>{open && <PlayerDetail row={row} showCareerProfile={!data.leagueHref} />}</td>
                    </tr>
                  </Fragment>;
                })}</tbody>
              </table>
            </div>
          : <p className="empty-state">No players match these filters.</p>}
      </section>
      <section className="card">
        <div className="section-header"><div><h2>Match orders</h2><p className="subtle">{formats[squadFormat]} defaults for the selected team.</p></div></div>
        <div className="form-grid">
          <LegacyField input="plan-intent" label="Batting intent" value={plan.intent} options={intentOptions} disabled={locked} />
          <LegacyField input="plan-toss" label="If you win the toss" value={plan.toss}
            options={[[ 'auto', 'Read conditions' ], [ 'bat', 'Bat first' ], [ 'bowl', 'Bowl first' ]]} disabled={locked} />
          <LegacyField input="plan-pitch" label="Home pitch preference" value={plan.pitch} options={pitchOptions} disabled={locked} />
          <LegacyField input="plan-field" label="Field preset" value={plan.fieldPreset ?? 'balanced'} options={fieldPresets} disabled={locked} />
          <LegacyField input="plan-keeper" label="Wicketkeeper" value={plan.keeperId ?? ''}
            options={[[ '', 'Best available' ], ...selectedOptions]} disabled={locked} />
          {Array.from({ length: 5 }, (_, index) => <LegacyField input={`plan-bowler-${index}`} label={`Bowling priority ${index + 1}`}
            value={plan.bowlers?.[index] ?? ''} options={[[ '', 'Automatic' ], ...selectedOptions]} disabled={locked} key={index} />)}
        </div>
      </section>
      <SurfaceReport profile={data.pitchProfile} pitch={data.pitchLabel ?? plan.pitch} />
    </>
  );
}
