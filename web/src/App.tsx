import { useEffect, useState } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { Sprite } from './components/Logo';
import Shell from './components/Shell';
import { Loading } from './components/ui';
import Assistant from './pages/Assistant';
import Billing from './pages/Billing';
import Devices from './pages/Devices';
import Home from './pages/Home';
import LeakAudit from './pages/LeakAudit';
import Login from './pages/Login';
import NetworkOps from './pages/NetworkOps';
import Profile from './pages/Profile';
import Servers from './pages/Servers';
import Settings from './pages/Settings';
import Signup from './pages/Signup';
import SplitTunnel from './pages/SplitTunnel';
import ThreatShield from './pages/ThreatShield';

/** The prototype's opening moment, shown once per browser session. */
function Splash() {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(() => {
    try {
      return sessionStorage.getItem('vaultis.splash') ? 'gone' : 'in';
    } catch {
      return 'in';
    }
  });

  useEffect(() => {
    if (phase !== 'in') return;
    try {
      sessionStorage.setItem('vaultis.splash', '1');
    } catch {
      /* private mode: show it every time */
    }
    const timer = window.setTimeout(() => setPhase('out'), 1000);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'out') return;
    const timer = window.setTimeout(() => setPhase('gone'), 500);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'gone') return null;

  return (
    <div className={`splash${phase === 'out' ? ' x' : ''}`} aria-hidden="true">
      <svg width="120" height="134">
        <use href="#logo" />
      </svg>
      <b>VAULTIS</b>
      <p>PRIVATE BY DESIGN</p>
    </div>
  );
}

function Protected() {
  const { ready, user } = useAuth();
  const location = useLocation();

  if (!ready) {
    return (
      <div className="auth" style={{ padding: 26 }}>
        <Loading lines={3} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return (
    <Shell>
      <Outlet />
    </Shell>
  );
}

function PublicOnly() {
  const { ready, user } = useAuth();
  if (!ready) return null;
  if (user) return <Navigate to="/" replace />;
  return <Outlet />;
}

export default function App() {
  return (
    <AuthProvider>
      <Sprite />
      <Splash />
      <Routes>
        <Route element={<PublicOnly />}>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
        </Route>

        <Route element={<Protected />}>
          <Route path="/" element={<Home />} />
          <Route path="/servers" element={<Servers />} />
          <Route path="/split-tunnel" element={<SplitTunnel />} />
          <Route path="/threat-shield" element={<ThreatShield />} />
          <Route path="/leak-audit" element={<LeakAudit />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/devices" element={<Devices />} />
          <Route path="/billing" element={<Billing />} />
          <Route path="/network-ops" element={<NetworkOps />} />
          <Route path="/profile" element={<Profile />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
