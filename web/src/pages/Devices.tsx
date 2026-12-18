import { useEffect, useState } from 'react';
import { api, describeError, type Device, type IssuedDevice } from '../api/vaultis';
import { Empty, ErrorNote, Loading, SimTag, Toggle } from '../components/ui';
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
  const [nodeId, setNodeId] = useState('');
  const [issued, setIssued] = useState<IssuedDevice | null>(null);
  const [qr, setQr] = useState<IssuedDevice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Devices · Vaultis';
  }, []);

  const nodes = servers.data?.nodes ?? [];

  useEffect(() => {
    const list = servers.data?.nodes;
    if (!nodeId && list && list.length > 0) setNodeId(list[0].id);
  }, [nodeId, servers.data]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Give the device a name of at least 2 characters.');
      return;
    }
    if (!nodeId) {
      setError('Pick an exit node first.');
      return;
    }
    setBusy('create');
    setError(null);
    setNotice(null);
    try {
      // Issued from a real exit node, with the node's AI DNS filter in the config.
      setIssued(await api.generateConfig(nodeId, trimmed, true, platform));
      setName('');
      list.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  /** Issues a fresh key for a device; the old one stops working immediately. */
  async function issue(id: string, mode: 'download' | 'qr') {
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      const result = await api.rotateDeviceKeys(id);
      if (mode === 'download') {
        download(result.fileName, result.config);
        setNotice('A fresh configuration was issued and downloaded. The previous key no longer works.');
      } else {
        setQr(result);
      }
      list.reload();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  async function toggleShield(device: Device) {
    setBusy(device.id);
    setError(null);
    try {
      const result = await api.setDeviceShield(device.id, !(device.aiDnsShieldEnabled ?? true));
      setNotice(result.note);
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
      if (qr?.device.id === id) setQr(null);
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
            Endpoint <b>{issued.endpoint ? `${issued.endpoint.host}:${issued.endpoint.port}` : 'unknown'}</b> — the
            address the WireGuard app dials.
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
            <label htmlFor="device-node">Exit node</label>
            <select id="device-node" value={nodeId} onChange={(event) => setNodeId(event.target.value)}>
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.city} · {node.provider}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button className="btn" type="submit" disabled={busy !== null || nodes.length === 0}>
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
                  {device.node ? ` · ${device.node.city} (${device.node.provider})` : device.server ? ` · ${device.server.city}` : ''}
                </small>
                <small>
                  AI Threat Shield{' '}
                  <Toggle
                    label={`AI Threat Shield for ${device.name}`}
                    on={device.aiDnsShieldEnabled ?? true}
                    disabled={busy !== null}
                    onChange={() => void toggleShield(device)}
                  />
                </small>
              </div>
              <div className="devact">
                <button type="button" disabled={busy !== null} onClick={() => void issue(device.id, 'download')}>
                  .conf
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void issue(device.id, 'qr')}>
                  QR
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

      {qr && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label="WireGuard QR code">
          <div className="panel">
            <div className="h3">{qr.device.name} · scan to import</div>
            {qr.qrDataUrl ? (
              <img src={qr.qrDataUrl} alt="WireGuard configuration QR code" width={280} height={280} />
            ) : (
              <ErrorNote message="The server did not return a QR code. Download the .conf file instead." />
            )}
            <div className="sub">
              Point the WireGuard app on the device at this code. A fresh key was just issued and replaces the
              previous one.
            </div>
            <div className="sub">
              Endpoint <b>{qr.endpoint ? `${qr.endpoint.host}:${qr.endpoint.port}` : 'unknown'}</b> — the address
              the WireGuard app dials.
            </div>
            <button type="button" className="btn" onClick={() => setQr(null)}>
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
}
