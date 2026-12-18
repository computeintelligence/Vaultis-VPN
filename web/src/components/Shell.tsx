import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import AssistantDrawer from './AssistantDrawer';
import { Header, Logo } from './Logo';
import { navItemFor, NAV } from './nav';

export default function Shell({ children }: { children: ReactNode }) {
  const { user, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const current = navItemFor(location.pathname);

  return (
    <div className="app">
      <nav className="sb" aria-label="Main">
        <div className="me">
          <div className="lg">
            <Logo width={26} height={29} />
          </div>
          <div>
            <b>{profile?.display_name ?? user?.displayName ?? 'Vaultis'}</b>
            <small>{user?.email ?? ''}</small>
          </div>
        </div>

        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nv${item.path === location.pathname ? ' on' : ''}`}
            aria-current={item.path === location.pathname ? 'page' : undefined}
            onClick={() => navigate(item.path)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d={item.icon} />
            </svg>
            {item.label}
          </button>
        ))}

        <button type="button" className="prem" onClick={() => navigate('/billing')}>
          GO PREMIUM
          <small>Start 3-day free trial (no ads)</small>
        </button>
      </nav>

      <main>
        <Header title={current.path === '/' ? 'VAULTIS' : current.label} subtitle={current.subtitle} />
        <div className="pg on">{children}</div>
      </main>

      <AssistantDrawer />
    </div>
  );
}
