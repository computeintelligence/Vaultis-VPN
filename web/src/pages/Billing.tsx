import { useEffect, useState } from 'react';
import { api, describeError, money, shortDate } from '../api/vaultis';
import { ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';

export default function Billing() {
  const { data, loading, error, reload } = useApi(() => api.getBilling());
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Billing · Vaultis';
  }, []);

  async function choose(planCode: string) {
    setBusy(planCode);
    setActionError(null);
    setMessage(null);
    try {
      const result = await api.startCheckout(planCode);
      setMessage(result.message);
      reload();
    } catch (cause) {
      setActionError(describeError(cause));
    } finally {
      setBusy(null);
    }
  }

  if (loading && !data) return <Loading lines={3} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <div className="ai">
        <span className="sp">✦</span>
        <span>
          You are on <b>{data.currentPlan?.name ?? 'Free trial'}</b>
          {data.subscription?.renewsAt ? ` · renews ${shortDate(data.subscription.renewsAt)}` : ''} ·{' '}
          {data.devicesUsed}/{data.currentPlan?.maxDevices ?? 1} devices in use. <SimTag label="Simulated billing" />
        </span>
      </div>

      {message && (
        <div className="state ok" role="status">
          <span className="sp">✓</span>
          <span>{message}</span>
        </div>
      )}
      {actionError && <ErrorNote message={actionError} />}

      <div className="stack">
        {data.plans.map((plan) => {
          const current = plan.code === data.currentPlan?.code;
          return (
            <div className={`plan${current ? ' cur' : ''}`} key={plan.code}>
              <div className="top">
                <b style={{ color: 'var(--ink)', fontSize: 14 }}>{plan.name}</b>
                {current && <span className="sim grey">Current</span>}
                <span className="price">
                  {plan.priceCents === 0 ? 'Free' : `${money(plan.priceCents)}/${plan.interval === 'year' ? 'yr' : 'mo'}`}
                </span>
              </div>
              <div className="sub">{plan.tagline}</div>
              <ul>
                {plan.features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
              {plan.code === 'trial' ? (
                <div className="sub">Every account starts here. No card needed.</div>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null || current}
                  onClick={() => void choose(plan.code)}
                >
                  {busy === plan.code ? 'Starting…' : current ? 'Active' : 'Choose this plan'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="sub">
        No payment provider is connected yet, so choosing a plan activates it in simulated mode and takes no
        money.
      </div>
    </>
  );
}
