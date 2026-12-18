import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, describeError, type Protocol } from '../api/vaultis';
import { ErrorNote, Loading, Segmented, SimTag, Toggle } from '../components/ui';
import { useApi } from '../hooks/useApi';

const PROTOCOLS: Protocol[] = ['WireGuard', 'OpenVPN', 'Shadowsocks'];

type LogLine = { text: string; tone: 'g' | 'r' | 'o'; tag: string };

export default function Settings() {
  const navigate = useNavigate();
  const { data, loading, error, reload, setData } = useApi(() => api.getSettings());
  const [actionError, setActionError] = useState<string | null>(null);
  const [dpiLog, setDpiLog] = useState<LogLine[]>([]);
  const [dpiRunning, setDpiRunning] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    document.title = 'Settings · Vaultis';
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  async function save(patch: Parameters<typeof api.saveSettings>[0]) {
    if (!data) return;
    setActionError(null);
    try {
      const saved = await api.saveSettings(patch);
      setData({ ...data, ...saved });
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  function simulateDpi() {
    if (!data) return;
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
    setDpiLog([]);
    setDpiRunning(true);

    const lines: LogLine[] = [
      { text: `Handshake sent on ${data.protocol}`, tone: 'g', tag: '…' },
      { text: 'No reply from network', tone: 'r', tag: 'timeout' },
      { text: 'Throttling pattern detected', tone: 'o', tag: 'DPI' },
      data.obfuscation
        ? { text: 'Wrapping packets in TLS/HTTPS', tone: 'g', tag: 'reconnected' }
        : { text: 'Obfuscation is off. Connection stays blocked.', tone: 'r', tag: 'failed' },
    ];

    lines.forEach((line, index) => {
      const timer = window.setTimeout(() => {
        setDpiLog((current) => [...current, line]);
        if (index === lines.length - 1) setDpiRunning(false);
      }, 600 * index);
      timers.current.push(timer);
    });
  }

  if (loading && !data) return <Loading lines={3} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="two">
      <div className="col">
        <div className="h3">Protocol</div>
        <Segmented
          label="Protocol"
          options={PROTOCOLS}
          value={data.protocol}
          onChange={(next) => void save({ protocol: next })}
        />
        <div className="sub">WireGuard is fastest. OpenVPN and Shadowsocks work on restrictive networks.</div>

        <div className="row">
          <span className="grow">
            <strong>Adaptive obfuscation</strong>
            <small>Wraps traffic in HTTPS/TLS if DPI blocks the handshake</small>
          </span>
          <Toggle label="Adaptive obfuscation" on={data.obfuscation} onChange={(next) => void save({ obfuscation: next })} />
        </div>

        <button
          type="button"
          className="btn"
          style={{ background: 'linear-gradient(90deg,#4a7ee0,#2a5fd0)' }}
          onClick={simulateDpi}
          disabled={dpiRunning}
        >
          Simulate censored network
        </button>
        <div className="inline">
          <SimTag />
          <span className="sub">Runs in your browser — no real censorship is applied.</span>
        </div>

        {dpiLog.length > 0 && (
          <div className="log">
            {dpiLog.map((line, index) => (
              <div key={index}>
                {line.text}
                <em className={line.tone}>{line.tag}</em>
              </div>
            ))}
          </div>
        )}

        {actionError && <ErrorNote message={actionError} />}
      </div>

      <div className="col">
        <div className="row">
          <span className="grow">
            <strong>Kill switch</strong>
            <small>System-wide firewall block on tunnel drop</small>
          </span>
          <Toggle label="Kill switch" on={data.killSwitch} onChange={(next) => void save({ killSwitch: next })} />
        </div>

        <div className="row">
          <span className="grow">
            <strong>Strict no-logs</strong>
            <small>Diskless RAM-only servers. No IPs, activity or timestamps stored.</small>
          </span>
          <Toggle label="Strict no-logs" on disabled onChange={() => undefined} />
        </div>

        <div className="row">
          <span className="grow">
            <strong>Split tunneling</strong>
            <small>Choose which apps bypass the VPN</small>
          </span>
          <button type="button" className="linkbtn" onClick={() => navigate('/split-tunnel')}>
            Open
          </button>
        </div>

        <div className="row">
          <span className="grow">
            <strong>WireGuard peers</strong>
            <small>Import a real configuration into the official app</small>
          </span>
          <button type="button" className="linkbtn" onClick={() => navigate('/devices')}>
            Open
          </button>
        </div>
      </div>
    </div>
  );
}
