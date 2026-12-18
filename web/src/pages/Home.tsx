import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, describeError, type Settings, type TunnelState } from '../api/vaultis';
import { ErrorNote, Loading, SimTag, Toggle } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { useThreatEvents } from '../session/store';

function duration(seconds: number): string {
  return [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':');
}

export default function Home() {
  const navigate = useNavigate();
  const { data, loading, error, reload, setData } = useApi(() => api.getOverview());
  const [tunnel, setTunnel] = useState<TunnelState | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const threats = useThreatEvents();
  const connected = tunnel?.connected ?? false;

  useEffect(() => {
    document.title = 'Vaultis VPN';
  }, []);

  useEffect(() => {
    if (!connected) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [connected]);

  async function toggleConnection() {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      setTunnel(connected ? await api.disconnectTunnel() : await api.connectTunnel());
    } catch (cause) {
      setActionError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function updateSetting(patch: Partial<Pick<Settings, 'killSwitch' | 'threatShield'>>) {
    if (!data) return;
    setActionError(null);
    try {
      const saved = await api.saveSettings(patch);
      setData({ ...data, settings: { ...data.settings, ...saved } });
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  if (loading && !data) return <Loading lines={3} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  const { route, settings } = data;
  const serverLabel = route.multiHop ? `${route.entry.city} → ${route.exit.city}` : route.entry.city;
  const hint = busy
    ? 'Probing nodes: load, packet loss, BGP congestion…'
    : connected
      ? tunnel?.note ??
        `Smart Route: ${route.entry.city} · ${route.entry.latencyMs} ms for ${route.activity.toLowerCase()} on ${route.protocol}${
          route.multiHop ? `, multi-hop via ${route.exit.city}` : ''
        }.`
      : 'Smart Route picks the fastest node for streaming, gaming or browsing.';

  return (
    <>
      <button
        type="button"
        className={`pw${connected ? ' on' : ''}${busy ? ' busy' : ''}`}
        aria-label={connected ? 'Disconnect' : 'Connect'}
        aria-pressed={connected}
        onClick={toggleConnection}
      >
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M12 3v9M6.3 6.6a8 8 0 1 0 11.4 0" />
        </svg>
      </button>

      <div className="ctr">
        {connected && <div className="tm">{duration(elapsed)}</div>}
        <div className={`st${connected ? ' on' : ''}`}>
          {connected ? (
            <>Status: <b>{tunnel?.protected ? 'Protected' : 'Connected'}</b></>
          ) : busy ? (
            'Connecting…'
          ) : (
            'Disconnected'
          )}
        </div>
        {connected && !tunnel?.protected && !tunnel?.simulated && (
          <div className="ip">Awaiting handshake</div>
        )}
        {connected && tunnel?.exitIp && (
          <div className="ip">
            Exit IP {tunnel.exitIp} {tunnel.simulated && <SimTag />}
          </div>
        )}
      </div>

      {actionError && <ErrorNote message={actionError} />}

      <div className="two">
        <div className="col">
          <button type="button" className="row" onClick={() => navigate('/servers')}>
            <span className="fl">{route.entry.flag}</span>
            <span className="grow">
              <small>Choose Server</small>
              <strong>{serverLabel}</strong>
            </span>
            ›
          </button>
          <button type="button" className="row" onClick={() => navigate('/settings')}>
            <span className="grow">
              <small>Choose Service</small>
              <strong>{settings.protocol}</strong>
            </span>
            ›
          </button>
          <div className="tr">
            <div>
              Download
              <b>—</b>
            </div>
            <div>
              Upload
              <b>—</b>
            </div>
          </div>
        </div>

        <div className="col">
          <div className="ai">
            <span className="sp">✦</span>
            <span>{hint}</span>
          </div>
          <div className="row">
            <span className="grow">
              <strong>Kill switch</strong>
              <small>Blocks all traffic if the tunnel drops</small>
            </span>
            <Toggle
              label="Kill switch"
              on={settings.killSwitch}
              onChange={(next) => void updateSetting({ killSwitch: next })}
            />
          </div>
          <div className="row">
            <span className="grow">
              <strong>Threat Shield</strong>
              <small>{threats.length} threats blocked this session</small>
            </span>
            <Toggle
              label="Threat Shield"
              on={settings.threatShield}
              onChange={(next) => void updateSetting({ threatShield: next })}
            />
          </div>
          {data.devices.total === 0 && (
            <div className="ai">
              <span className="sp">✦</span>
              <span>
                No device yet. <button type="button" className="linkbtn" onClick={() => navigate('/devices')}>Add one</button> to
                generate a real WireGuard configuration.
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
