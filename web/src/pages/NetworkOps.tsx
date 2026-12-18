import { useEffect, useState } from 'react';
import { api, describeError, type DeployBundle, type OpsOutcome, type VpnNode } from '../api/vaultis';
import { useAuth } from '../auth';
import { ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';

const ACTIONS = [
  { id: 'traffic_spike', label: 'Simulate traffic spike', style: undefined },
  {
    id: 'node_failure',
    label: 'Simulate node failure',
    style: { background: 'linear-gradient(90deg,#4a7ee0,#2a5fd0)' },
  },
  {
    id: 'port_scan',
    label: 'Simulate port scan',
    style: { background: 'linear-gradient(90deg,#ffc53d,#ff8a1f)' },
  },
] as const;

const PROVIDERS = ['Oracle', 'DigitalOcean', 'Vultr', 'Hetzner', 'AbsoluteHosting', 'Custom'] as const;

function statusClass(status: VpnNode['status']): string {
  return status === 'online' ? 'ok' : status === 'degraded' ? 'warn' : status === 'offline' ? 'bad' : '';
}

function pct(value: number, total: number): number {
  if (!total) return 0;
  return Math.min(100, Math.round((value / total) * 100));
}

function FleetCard({ node }: { node: VpnNode }) {
  return (
    <div className="fnode">
      <div className="top">
        <div>
          <div className="name">{node.city}</div>
          <small className="sub">{node.name}</small>
        </div>
        <span className={`badge ${statusClass(node.status)}`}>{node.status}</span>
      </div>
      <div className="inline">
        <span className="badge">{node.provider}</span>
        <span className="badge">{node.countryCode}</span>
        <span className="badge">health {node.aiHealthScore}</span>
      </div>
      <div className="meter">
        <span>CPU {Math.round(node.cpuLoadPercent)}%</span>
        <span className="bar">
          <i style={{ width: `${Math.min(100, node.cpuLoadPercent)}%`, ...(node.cpuLoadPercent > 85 ? { background: '#d6453d' } : {}) }} />
        </span>
      </div>
      <div className="meter">
        <span>
          Bandwidth {Math.round(node.bandwidthUsedGb)} / {Math.round(node.bandwidthLimitGb)} GB
        </span>
        <span className="bar">
          <i
            style={{
              width: `${pct(node.bandwidthUsedGb, node.bandwidthLimitGb)}%`,
              ...(pct(node.bandwidthUsedGb, node.bandwidthLimitGb) > 95 ? { background: '#d6453d' } : {}),
            }}
          />
        </span>
      </div>
      <small className="sub">
        {node.activePeersCount} peers · {node.latencyMs} ms · wg {node.wgPort}
      </small>
    </div>
  );
}

function AddNodeWizard({ onRegistered }: { onRegistered: () => void }) {
  const [form, setForm] = useState({
    name: '',
    city: '',
    countryCode: '',
    publicIp: '',
    provider: 'Hetzner' as (typeof PROVIDERS)[number],
    wgPort: 51820,
    bandwidthLimitGb: 1000,
  });
  const [bundle, setBundle] = useState<DeployBundle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.deployNode({
        name: form.name.trim(),
        city: form.city.trim(),
        countryCode: form.countryCode.trim().toUpperCase(),
        ...(form.publicIp.trim() ? { publicIp: form.publicIp.trim() } : {}),
        provider: form.provider,
        wgPort: form.wgPort,
        bandwidthLimitGb: form.bandwidthLimitGb,
      });
      setBundle(result);
      onRegistered();
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!bundle) return;
    try {
      await navigator.clipboard.writeText(bundle.script);
      setNotice('Bootstrap script copied.');
    } catch {
      setError('Your browser blocked clipboard access. Select the script and copy it by hand.');
    }
  }

  return (
    <div className="stack">
      <div className="h3">Add a Docker node</div>
      <form className="stack" onSubmit={submit}>
        <div className="inline">
          <div className="fld growx">
            <label htmlFor="node-name">Name</label>
            <input
              id="node-name"
              placeholder="Johannesburg - Node 01"
              value={form.name}
              maxLength={60}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </div>
          <div className="fld growx">
            <label htmlFor="node-provider">Provider</label>
            <select
              id="node-provider"
              value={form.provider}
              onChange={(event) => setForm({ ...form, provider: event.target.value as (typeof PROVIDERS)[number] })}
            >
              {PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {provider}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="inline">
          <div className="fld growx">
            <label htmlFor="node-city">City</label>
            <input
              id="node-city"
              placeholder="Johannesburg"
              value={form.city}
              maxLength={60}
              onChange={(event) => setForm({ ...form, city: event.target.value })}
            />
          </div>
          <div className="fld growx">
            <label htmlFor="node-country">Country code</label>
            <input
              id="node-country"
              placeholder="ZA"
              value={form.countryCode}
              maxLength={2}
              onChange={(event) => setForm({ ...form, countryCode: event.target.value })}
            />
          </div>
          <div className="fld growx">
            <label htmlFor="node-ip">Public IP</label>
            <input
              id="node-ip"
              placeholder="203.0.113.10"
              value={form.publicIp}
              maxLength={64}
              onChange={(event) => setForm({ ...form, publicIp: event.target.value })}
            />
          </div>
        </div>
        <div className="inline">
          <div className="fld growx">
            <label htmlFor="node-port">WireGuard port</label>
            <input
              id="node-port"
              type="number"
              min={1}
              max={65535}
              value={form.wgPort}
              onChange={(event) => setForm({ ...form, wgPort: Number(event.target.value) })}
            />
          </div>
          <div className="fld growx">
            <label htmlFor="node-bw">Monthly bandwidth (GB)</label>
            <input
              id="node-bw"
              type="number"
              min={1}
              value={form.bandwidthLimitGb}
              onChange={(event) => setForm({ ...form, bandwidthLimitGb: Number(event.target.value) })}
            />
          </div>
        </div>
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Building the bundle…' : 'Register node and generate bootstrap'}
        </button>
      </form>

      {error && <ErrorNote message={error} />}
      {notice && (
        <div className="state ok" role="status">
          <span className="sp">✓</span>
          <span>{notice}</span>
        </div>
      )}

      {bundle && (
        <>
          <div className="ai">
            <span className="sp">✦</span>
            <span>
              {bundle.node.name} is registered as <b>provisioning</b>. Save the script below as{' '}
              <b>vaultis-node.sh</b>, run it on the VPS, and the node starts reporting to{' '}
              {bundle.webhookUrl} every 60 seconds.
            </span>
          </div>
          <div className="cfg" aria-label="Node bootstrap script">
            {bundle.script}
          </div>
          <div className="inline">
            <button
              type="button"
              className="btn"
              style={{ width: 'auto', padding: '10px 18px', background: 'linear-gradient(90deg,#4a7ee0,#2a5fd0)' }}
              onClick={() => void copy()}
            >
              Copy script
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function FleetConsole() {
  const fleet = useApi(() => api.getOpsFleet());
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<OpsOutcome | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: (typeof ACTIONS)[number]['id']) {
    setBusy(action);
    setActionError(null);
    try {
      setOutcome(await api.runOpsAction(action));
      fleet.reload();
    } catch (cause) {
      setActionError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="ai">
        <span className="sp">✦</span>
        <span>
          Node health, load and bandwidth come from each Docker node's own telemetry. The drills below are
          simulated. This view is for operators. <SimTag label="Simulated drills" />
        </span>
      </div>

      <div className="h3">Docker fleet</div>
      {fleet.loading && !fleet.data ? (
        <Loading lines={3} />
      ) : fleet.error && !fleet.data ? (
        <ErrorNote message={fleet.error} onRetry={fleet.reload} />
      ) : (
        <div className="grid">
          {(fleet.data?.vpnNodes ?? []).map((node) => (
            <FleetCard key={node.id} node={node} />
          ))}
        </div>
      )}

      <div className="two">
        <div className="col">
          <div className="h3">Fleet load</div>
          <div>
            {(fleet.data?.nodes ?? []).map((node) => (
              <div className="node" key={node.serverId}>
                <span className="n">{node.city}</span>
                <span className="bar">
                  <i
                    style={{
                      width: `${node.loadPct}%`,
                      ...(node.status !== 'online' ? { background: '#d6453d' } : {}),
                    }}
                  />
                </span>
                <small>
                  {node.status === 'online'
                    ? fleet.data?.simulated
                      ? `${node.loadPct}% load`
                      : `${node.peers} peers · ${node.loadPct}% load`
                    : node.status}
                </small>
              </div>
            ))}
          </div>

          <div className="h3">Agents</div>
          {ACTIONS.map((action) => (
            <button
              key={action.id}
              type="button"
              className="btn"
              style={action.style}
              disabled={busy !== null}
              onClick={() => void run(action.id)}
            >
              {busy === action.id ? 'Running…' : action.label}
            </button>
          ))}

          {actionError && <ErrorNote message={actionError} />}

          <div className="log">
            {outcome?.steps.map((step, index) => (
              <div key={index}>
                {step.message}
                <em className={step.outcome === 'done' ? 'g' : step.outcome === 'isolated' ? 'r' : 'o'}>
                  {step.outcome}
                </em>
              </div>
            ))}
            {(fleet.data?.events ?? [])
              .filter((event) => !outcome || event.kind !== outcome.action)
              .map((event) => (
                <div key={event.id}>
                  {event.message}
                  <em className={event.outcome === 'done' ? 'g' : event.outcome === 'isolated' ? 'r' : 'o'}>
                    {event.outcome}
                  </em>
                </div>
              ))}
          </div>
        </div>

        <div className="col">
          <AddNodeWizard onRegistered={fleet.reload} />
        </div>
      </div>
    </>
  );
}

export default function NetworkOps() {
  const { profile } = useAuth();

  useEffect(() => {
    document.title = 'Network Ops · Vaultis';
  }, []);

  if (profile?.role !== 'admin') {
    return (
      <div className="state err" role="alert">
        <span className="sp">⚠</span>
        <span>
          Network Ops is for Vaultis operators. Ask an operator to grant your account the admin role, then
          reload this screen.
        </span>
      </div>
    );
  }

  return <FleetConsole />;
}
