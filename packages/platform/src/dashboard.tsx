import { createRoot, type Root } from 'react-dom/client';

interface DashboardButton {
  label: string;
  target: string;
  tone: string;
  command: boolean;
}

interface DashboardData {
  club: string;
  description: string;
  buttons: DashboardButton[];
  hero: {
    label: string;
    title: string;
    opponent?: string;
    detail: string;
    buttons: DashboardButton[];
  };
  metrics: [label: string, value: string | number, detail: string][];
  form: { id: string; label: string; tone: string }[];
  results: { id: string; round: number; format: string; opponent: string; result: string }[];
  inbox: string[];
}

function DashboardControls({ buttons }: { buttons: DashboardButton[] }) {
  return (
    <div className="actions">
      {buttons.map(({ label, target, tone, command }) => command
        ? <button type="button" className={`button ${tone}`} data-action={target} key={target}>{label}</button>
        : <a href={`#${target}`} className={`button ${tone}`} key={target}>{label}</a>)}
    </div>
  );
}

function Dashboard({ data }: { data: DashboardData }) {
  const { club, description, buttons, hero, metrics, form, results, inbox } = data;
  const heroButtons = hero.buttons.some(button => button.target === 'matchweek') ? hero.buttons : [
    { label: 'Matchweek', target: 'matchweek', tone: 'primary', command: false },
    ...hero.buttons.map(button => button.tone === 'primary' ? { ...button, tone: 'secondary' } : button),
  ];
  return (
    <>
      <div className="page-header">
        <div><p className="eyebrow">Club Overview</p><h1>{club}</h1><p className="page-description">{description}</p></div>
        <DashboardControls buttons={buttons} />
      </div>
      <section className="hero matchday-hero" aria-label={hero.opponent ? 'Next fixture' : undefined}>
        <div className="hero-content">
          <p className="eyebrow hero-eyebrow">{hero.opponent && <><span className="status-dot" /> </>}{hero.label}</p>
          <h2>{hero.title}{hero.opponent && <><br /><span>vs {hero.opponent}</span></>}</h2>
          <p className="hero-meta">{hero.detail}</p>
          <DashboardControls buttons={heroButtons} />
        </div>
      </section>
      <div className="metric-grid">
        {metrics.map(([label, value, detail]) => (
          <article className="metric" key={label}>
            <p className="metric-label">{label}</p><strong className="metric-value">{value}</strong><small>{detail}</small>
          </article>
        ))}
        <article className="metric">
          <p className="metric-label">Recent Form</p>
          <div className="form-badges">
            {form.length ? form.map(item => <span className={`badge ${item.tone}`} key={item.id}>{item.label}</span>) : <span className="badge">Season opener</span>}
          </div>
          <small>{form.length ? 'Most recent first' : 'Awaiting first result'}</small>
        </article>
      </div>
      <div className="dashboard-grid">
        <section className="card">
          <div className="section-header"><h2>Recent results</h2><a className="button ghost" href="#fixtures">Fixtures →</a></div>
          {results.length ? (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent results">
              <table>
                <thead><tr><th scope="col">Round</th><th scope="col">Opponent</th><th scope="col">Result</th></tr></thead>
                <tbody>{results.map(item => (
                  <tr key={item.id}><td>{item.round} <small>{item.format}</small></td><td>{item.opponent}</td><td>{item.result}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="empty-state">Your scorecards will appear here after the opening round.</p>}
        </section>
        <section className="card">
          <div className="section-header"><h2>Club inbox</h2><a className="button ghost" href="#office">Club office →</a></div>
          {inbox.length ? <ul className="activity-list">{inbox.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            : <p className="empty-state">Club updates will appear here as the season progresses.</p>}
        </section>
      </div>
    </>
  );
}

export function createDashboardRenderer() {
  let dashboardRoot: Root | undefined;
  return {
    render(container: HTMLElement, data: DashboardData) {
      if (!dashboardRoot) {
        const mount = document.createElement('div');
        mount.dataset.reactDashboard = '';
        container.replaceChildren(mount);
        dashboardRoot = createRoot(mount);
      }
      dashboardRoot.render(<Dashboard data={data} />);
    },
    clear() {
      dashboardRoot?.unmount();
      dashboardRoot = undefined;
    },
  };
}
