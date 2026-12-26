import { useEffect, useState, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { currency, formats, type DeliveryLabData, type ProductionData, type ProductionRoute } from './production-data';
import { ActionButton, SquadWorkspace, SurfaceReport } from './squad-workspace';
import './production.css';

const localTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

function eventTime(timestamp: number | null | undefined) {
  if (!timestamp || !Number.isFinite(timestamp)) return null;
  const value = new Date(timestamp);
  if (!Number.isFinite(value.getTime())) return null;
  return <time dateTime={value.toISOString()} title={value.toUTCString()}>{localTime.format(value)}</time>;
}

function WeekTimeline({ data, count }: { data: ProductionData; count: number }) {
  const { week, match, fixture } = data;
  const phase = week?.phase.toUpperCase();
  const final = match?.status.toUpperCase() === 'COMPLETE' || phase === 'FINAL';
  const live = !!match && !final;
  const locked = phase === 'LOCKED' || phase === 'ORDERS_LOCKED' || live || final;
  const weekSettled = phase === 'SETTLED';
  const active = final ? 3 : live ? 2 : locked ? 1 : 0;
  const stages = [
    { title: 'Set the XI', description: fixture ? `${count} of 11 players selected` : 'No club fixture', time: eventTime(week?.openedAt) },
    { title: 'Lock orders', description: locked ? 'Lineup and tactics recorded' : 'Confirm the lineup and tactics', time: eventTime(week?.orderLockAt) },
    { title: 'Play the fixture', description: live ? 'Match in progress' : final ? 'Result recorded' : 'Live play or simulation', time: eventTime(week?.kickoffAt) },
    { title: 'Settle the round', description: final ? 'Ready to update the club accounts' : 'Standings, scorecards and finances', time: eventTime(week?.closedAt) },
  ];

  return (
    <ol className="production-week-steps" aria-label="Matchweek stages">
      {stages.map((stage, index) => (
        <li key={stage.title} aria-current={!weekSettled && index === active ? 'step' : undefined}
          data-complete={weekSettled || index < active ? '' : undefined}>
          <span className="production-step-index" aria-hidden="true">{index + 1}</span>
          <div><strong>{stage.title}</strong><p>{stage.description}</p>{stage.time && <small>{stage.time}</small>}</div>
        </li>
      ))}
    </ol>
  );
}

function FinanceSummary({ data }: { data: ProductionData }) {
  const { finance, club, ledger = [] } = data;
  const values = [
    ['Club balance', finance?.cash ?? club.budget],
    ['Committed bids', finance?.committed ?? 0],
    ['Available funds', finance?.available ?? club.budget],
    ['Projected round change', finance?.projectedNet],
  ] as const;
  return (
    <section className="card">
      <div className="section-header"><div><h2>Club finances</h2><p className="subtle">Cash, current commitments and recent postings.</p></div>
        <a className="button ghost" href="#office">Club office</a></div>
      <dl className="production-stat-list">
        {values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{currency(value)}</dd></div>)}
      </dl>
      {!!ledger.length && <div className="table-wrap" role="region" aria-label="Recent club transactions" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Posting</th><th scope="col">Amount</th><th scope="col">Balance</th></tr></thead>
          <tbody>{ledger.slice(0, 6).map((entry, index) => <tr key={entry.id ?? index}>
            <th scope="row">{entry.description ?? entry.category ?? 'Club transaction'}</th>
            <td className="production-number">{currency(entry.amount)}</td><td className="production-number">{currency(entry.balance)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  );
}

function MatchweekWorkspace({ data }: { data: ProductionData }) {
  const { fixture, club, match, season, round, squadFormat, blocked, lastResult, week } = data;
  const count = (data.fixtureLineupIds ?? (fixture?.format === squadFormat ? data.lineupIds : [])).length;
  const phase = week?.phase.toUpperCase();
  const final = match?.status.toUpperCase() === 'COMPLETE' || phase === 'FINAL';
  const live = !!match && !final;
  const locked = phase === 'LOCKED' || phase === 'ORDERS_LOCKED';
  const fixtureDetails = fixture ? [formats[fixture.format], fixture.home === undefined ? undefined : fixture.home ? 'Home' : 'Away', fixture.venue].filter(Boolean) : [];

  return (
    <>
      <div className="page-header">
        <div><p className="eyebrow">Season {season} · Round {round}</p><h1>Matchweek</h1>
          <p className="page-description">Prepare the XI, play the fixture and settle the round.</p></div>
        <a className="button secondary" href="#fixtures">Fixture list</a>
      </div>
      <section className="card">
        <div className="section-header">
          <div><h2>{fixture ? `${club.name} vs ${fixture.opponent}` : data.seasonFinished ? 'Season complete' : 'No club fixture'}</h2>
            {fixtureDetails.length > 0 && <p className="subtle">
              {match?.engineVersion && [...fixtureDetails, match.engineVersion === 'v2' ? 'Weighted engine' : 'Original engine'].join(' · ')}
              {!match?.engineVersion && fixtureDetails.join(' · ')}
            </p>}</div>
          {fixture && <span className="badge">{final ? 'Result ready' : live ? 'Live' : locked ? 'Orders locked' : 'Orders open'}</span>}
        </div>
        {fixture && <WeekTimeline data={data} count={count} />}
        {blocked && !match && <p className="production-note" role="status">{blocked}</p>}
        {match?.result?.text && <p className="production-note"><strong>{match.result.text}</strong></p>}
        <div className="actions production-week-action">
          {!fixture
            ? data.seasonFinished
              ? <ActionButton tone="primary" command="new-season">Start next season</ActionButton>
              : <ActionButton tone="primary" command="skip-round" disabled={!!blocked}>Advance matchweek</ActionButton>
            : final
              ? <ActionButton tone="primary" command="record-match">Settle round</ActionButton>
              : live
                ? <><a className="button primary" href="#match">Resume match</a><ActionButton command="simulate">Simulate to result</ActionButton></>
                : locked
                  ? <><ActionButton tone="primary" command="production-start" disabled={!!blocked}>Start fixture</ActionButton>
                    <ActionButton command="production-unlock">Unlock orders</ActionButton></>
                  : <><a className="button secondary" href="#squad">Review playing XI</a>
                    <ActionButton tone="primary" command="production-lock" disabled={count !== 11 || !!blocked}>Lock match orders</ActionButton></>}
        </div>
      </section>
      {lastResult && <section className="card">
        <div className="section-header">
          <div><h2>Last settled fixture</h2><p className="subtle">{[lastResult.opponent, lastResult.format, lastResult.round ? `Round ${lastResult.round}` : undefined].filter(Boolean).join(' · ')}</p></div>
          <span className="badge good">Settled</span>
        </div>
        <p>{lastResult.text}</p>
      </section>}
      {fixture && <SurfaceReport profile={data.pitchProfile} pitch={data.pitchLabel ?? data.plan.pitch} />}
      <FinanceSummary data={data} />
    </>
  );
}

interface AccountResponse {
  configured: boolean;
  account: { id: string; displayName: string; email?: string | null; emailVerified?: boolean } | null;
  csrfToken: string | null;
}

function AccountWorkspace() {
  const [profile, setProfile] = useState<AccountResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setError('');
    void fetch('/api/account', { credentials: 'same-origin', cache: 'no-store', signal: request.signal }).then(async response => {
      if (!response.ok) throw new Error('Account request failed.');
      const data = await response.json() as AccountResponse;
      if (!request.signal.aborted) setProfile(data);
    }).catch(() => {
      if (!request.signal.aborted) setError('Account status could not be loaded.');
    });
    return () => request.abort();
  }, [retry]);

  async function signOut() {
    if (!profile?.csrfToken || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'x-csrf-token': profile.csrfToken },
      });
      if (!response.ok) throw new Error('Sign-out request failed.');
      setProfile({ ...profile, account: null, csrfToken: null });
    } catch {
      setError('Sign-out could not be completed. Refresh your account and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div><p className="eyebrow">Manager profile</p><h1>Account</h1>
          <p className="page-description">Sign in to manage your clubs in shared leagues.</p></div>
        <a className="button secondary" href="#overview">Club overview</a>
      </div>
      {error && <section className="card">
        <p className="production-note" role="alert">{error}</p>
        <button type="button" className="button secondary" onClick={() => setRetry(value => value + 1)}>Refresh account</button>
      </section>}
      {!profile
        ? !error && <section className="card"><p role="status">Checking your sign-in…</p></section>
        : profile.account
          ? <section className="card">
              <div className="section-header"><h2>{profile.account.displayName}</h2><span className="badge good">Signed in</span></div>
              {profile.account.email && <dl className="production-account-details">
                <div><dt>Email</dt><dd>{profile.account.email}</dd></div>
                <div><dt>Verification</dt><dd>{profile.account.emailVerified ? 'Verified' : 'Pending'}</dd></div>
              </dl>}
              <div className="actions">
                <a className="button primary" href="#league">Open online career</a>
                <button type="button" className="button secondary" onClick={() => void signOut()} disabled={!profile.csrfToken || busy}>
                  {busy ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </section>
          : <section className="card">
              <div className="section-header"><h2>{profile.configured ? 'Sign in to Creasecraft' : 'Online sign-in setup pending'}</h2></div>
              <p>{profile.configured ? 'Use your linked identity provider to sign in. Your solo career is saved in this browser.'
                  : 'Account sign-in is awaiting HTTPS and identity-provider setup on this server. Founding League registration opens when that setup is complete.'}</p>
              <div className="actions">
                {profile.configured && <a className="button primary" href={`/api/auth/login?returnTo=${encodeURIComponent('/#account')}`}>Sign in</a>}
                <a className="button secondary" href="#matchweek">Continue solo career</a>
              </div>
            </section>}
    </>
  );
}

export function createProductionRenderer(DeliveryLab?: ComponentType<{ data: DeliveryLabData }>) {
  let root: Root | undefined;
  let host: HTMLElement | undefined;
  function mountIn(container: HTMLElement) {
    if (!root || host !== container) {
      root?.unmount();
      host = container;
      const mount = document.createElement('div');
      mount.className = 'production-workspace';
      container.replaceChildren(mount);
      root = createRoot(mount);
    }
    return root;
  }
  return {
    render(container: HTMLElement, route: ProductionRoute, data: ProductionData) {
      mountIn(container).render(route === 'squad' ? <SquadWorkspace data={data} />
        : route === 'matchweek' ? <MatchweekWorkspace data={data} />
        : <AccountWorkspace />);
    },
    ...(DeliveryLab ? { renderLab(container: HTMLElement, data: DeliveryLabData) {
      mountIn(container).render(<DeliveryLab key={data.sourceKey} data={data} />);
    } } : {}),
    clear() {
      root?.unmount();
      root = undefined;
      host = undefined;
    },
  };
}
