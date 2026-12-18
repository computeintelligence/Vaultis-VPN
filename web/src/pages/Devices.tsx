import { useEffect, useState } from 'react';
import { api, describeError, type Device, type IssuedDevice } from '../api/vaultis';
import { Empty, ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';

const PLATFORMS: Device['platform'][] = ['phone', 'desktop', 'tablet', 'router'];

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function Devices() {
  const list = useApi(() => api.listDevices());
  const servers = useApi(() => api.listServers());
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<Device['platform']>('phone');
  const [serverId, setServerId] = useState('fra-1');
  const [issued, setIssued] = useState<IssuedDevice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Devices · Vaultis';
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Give the device a name of at least 2 characters.');
      return;
    }
    setBusy('create');
    setError(null);
    setNotice(null);
    try {
      setIssued(await api.createDevice(trimmed, platform, serverId));
      setName('');
      list.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function rotate(id: string) {
    setBusy(id);
    setError(null);
    try {
      setIssued(await api.rotateDeviceKeys(id));
      list.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function revoke(id: string, deviceName: string) {
    if (!window.confirm(`Revoke ${deviceName}? Its key stops working immediately.`)) return;
    setBusy(id);
    setError(null);
    try {
      await api.revokeDevice(id);
      if (issued?.device.id === id) setIssued(null);
      setNotice(`${deviceName} was revoked.`);
      list.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.config);
      setNotice('Configuration copied.');
    } catch {
      setError('Your browser blocked clipboard access. Download the file instead.');
    }
  }

  return (
    <>
      <div className="ai">
        <span className="sp">✦</span>
        <span>
          Each device gets a real WireGuard keypair. Import the configuration into the official WireGuard app —
          Vaultis never keeps the private key.{' '}
          {list.data?.simulated ? <SimTag label="Simulated provisioning" /> : null}
        </span>
      </div>

      {error && <ErrorNote message={error} />}
      {notice && (
        <div className="state ok" role="status">
          <span className="sp">✓</span>
          <span>{notice}</span>
        </div>
      )}

      {issued && (
        <div className="stack">
          <div className="h3">
            {issued.fileName} · shown once
          </div>
          <div className="cfg" aria-label="WireGuard configuration">
            {issued.config}
          </div>
          <div className="inline">
            <button type="button" className="btn" style={{ width: 'auto', padding: '10px 18px' }} onClick={() => void copy()}>
              Copy
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: 'auto', padding: '10px 18px', background: 'linear-gradient(90deg,#4a7ee0,#2a5fd0)' }}
              onClick={() => download(issued.fileName, issued.config)}
            >
              Download .conf
            </button>
            <button type="button" className="linkbtn" onClick={() => setIssued(null)}>
              Done
            </button>
          </div>
          <div className="sub">
            The private key in this file is not stored on our servers. Save it now — rotating the device issues a
            new one.
          </div>
        </div>
      )}

      <form className="stack" onSubmit={create}>
        <div className="h3">Add a device</div>
        <div className="fld">
          <label htmlFor="device-name">Name</label>
          <input
            id="device-name"
            placeholder="e.g. Alex’s phone"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="inline">
          <div className="fld growx">
            <label htmlFor="device-platform">Platform</label>
            <select
              id="device-platform"
              value={platform}
              onChange={(event) => setPlatform(event.target.value as Device['platform'])}
            >
              {PLATFORMS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          <div className="fld growx">
            <label htmlFor="device-server">Server</label>
            <select id="device-server" value={serverId} onChange={(event) => setServerId(event.target.value)}>
              {(servers.data?.servers ?? []).map((server) => (
                <option key={server.id} value={server.id}>
                  {server.flag} {server.city}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button className="btn" type="submit" disabled={busy !== null}>
          {busy === 'create' ? 'Generating keys…' : 'Generate configuration'}
        </button>
      </form>

      <div className="h3">Your devices</div>
      {list.loading && !list.data ? (
        <Loading lines={2} />
      ) : list.error && !list.data ? (
        <ErrorNote message={list.error} onRetry={list.reload} />
      ) : (list.data?.devices.length ?? 0) === 0 ? (
        <Empty>No devices yet. Generate a configuration above and import it into the WireGuard app.</Empty>
      ) : (
        <div className="stack">
          {list.data?.devices.map((device) => (
            <div className="dev" key={device.id}>
              <div className="meta">
                <b>
                  {device.name} {device.provisionStatus !== 'provisioned' && <SimTag />}
                </b>
                <small>
                  {device.platform} · {device.assignedIp}
                  {device.server ? ` · ${device.server.flag} ${device.server.city}` : ''}
                </small>
                <small>{device.publicKey}</small>
              </div>
              <div className="devact">
                <button type="button" disabled={busy !== null} onClick={() => void rotate(device.id)}>
                  {busy === device.id ? '…' : 'Rotate'}
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busy !== null}
                  onClick={() => void revoke(device.id, device.name)}
                >
                  Revoke
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
