import { useEffect, useState } from 'react';
import { api, describeError, type OpsOutcome } from '../api/vaultis';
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
          Fleet health comes from the nodes themselves; the drills below are simulated. This view is for
          operators. <SimTag label="Simulated drills" />
        </span>
      </div>

      <div className="two">
        <div className="col">
          <div className="h3">Fleet load</div>
          {fleet.loading && !fleet.data ? (
            <Loading lines={3} />
          ) : fleet.error && !fleet.data ? (
            <ErrorNote message={fleet.error} onRetry={fleet.reload} />
          ) : (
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
          )}
        </div>

        <div className="col">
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
