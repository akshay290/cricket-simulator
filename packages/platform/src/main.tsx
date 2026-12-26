import { Fragment, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { openCareerStore, type CareerStore } from './career-store';
import { createDashboardRenderer } from './dashboard';
import { createProductionRenderer } from './production';

declare global {
  interface Window {
    CreasecraftSaveStore?: CareerStore;
    CreasecraftDashboard?: ReturnType<typeof createDashboardRenderer>;
    CreasecraftProduction?: ReturnType<typeof createProductionRenderer>;
  }
}

const navigation = [
  { label: 'Matchday', links: [
    ['overview', '◫', 'Overview'], ['matchweek', '▧', 'Matchweek'], ['squad', '▤', 'Squad & XI'], ['match', '◉', 'Match Centre'],
    ...(import.meta.env.DEV ? [['delivery-lab', '⇄', 'Delivery Lab']] : []),
    ['fixtures', '▦', 'Fixtures'], ['tables', '≡', 'League Tables'], ['cups', '◇', 'Cups'], ['records', '▥', 'Records'],
  ] },
  { label: 'Club management', links: [
    ['training', '↗', 'Training'], ['recruitment', '⊕', 'Recruitment'],
    ['auction', '↔', 'Player Auctions'], ['office', '◇', 'Club Office'],
  ] },
  { label: 'Other modes', links: [
    ['international', '◎', 'Test Cricket'], ['league', '◈', 'Online Career'], ['online', '↔', 'Quick Online Match'],
  ] },
  { label: 'Manager', links: [['account', '○', 'Account']] },
];

const compatibilityModules = [
  'engine.js', 'career.js', 'international.js', 'auction.js', 'online.js', 'match-centre-data.js', 'competition-stats.js', 'league-ui.js', 'app.js',
];

function loadScript(file: string): Promise<void> {
  const script = document.createElement('script');
  script.src = `/compat/${file}`;
  return new Promise((resolve, reject) => {
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error(`Could not load ${file}.`)), { once: true });
    document.head.append(script);
  });
}

async function startGame() {
  window.CreasecraftSaveStore = await openCareerStore();
  window.CreasecraftDashboard = createDashboardRenderer();
  const lab = import.meta.env.DEV ? (await import('./delivery-lab')).DeliveryLab : undefined;
  window.CreasecraftProduction = createProductionRenderer(lab);
  for (const file of compatibilityModules) await loadScript(file);
}

function Sidebar() {
  return (
    <aside className="sidebar" aria-label="Club navigation">
      <a className="brand" href="#overview" aria-label="Creasecraft overview">
        <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
        <span><strong>Creasecraft</strong><small>Cricket Manager</small></span>
      </a>
      <div className="sidebar-club" id="sidebar-club" />
      <nav className="main-nav" aria-label="Game sections">
        {navigation.map(group => (
          <Fragment key={group.label}>
            <p className="nav-label">{group.label}</p>
            {group.links.map(([route, icon, label]) => (
              <a className="nav-link" key={route} href={`#${route}`}><span aria-hidden="true">{icon}</span>{label}</a>
            ))}
          </Fragment>
        ))}
      </nav>
      <div className="sidebar-foot"><span className="status-dot" /> Local career</div>
    </aside>
  );
}

function App() {
  const [error, setError] = useState<string>();
  useEffect(() => {
    void startGame().catch((failure: Error) => setError(failure.message));
  }, []);

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <div className="app-shell">
        <Sidebar />
        <main id="main-content" className="main-content" tabIndex={-1}>
          <header className="topbar" id="topbar" />
          <div className="content" id="view">{error ? <p role="alert">{error}</p> : <p>Loading career…</p>}</div>
        </main>
      </div>
      <div className="toast" id="toast" role="status" hidden />
    </>
  );
}

const target = document.getElementById('root');
if (!target) throw new Error('The game container is unavailable.');
createRoot(target).render(<App />);
