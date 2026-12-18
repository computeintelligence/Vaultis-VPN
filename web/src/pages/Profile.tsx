import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, describeError, shortDate } from '../api/vaultis';
import { useAuth } from '../auth';
import { ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';

export default function Profile() {
  const navigate = useNavigate();
  const { signOut, refresh } = useAuth();
  const { data, loading, error, reload, setData } = useApi(() => api.getProfile());
  const [name, setName] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = 'Profile · Vaultis';
  }, []);

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    const next = name.trim();
    if (!next || !data) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.updateProfile(next);
      setData({ ...data, displayName: next });
      await refresh();
      setName('');
    } catch (cause) {
      setActionError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading lines={3} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <div className="badge">
        <span>♛</span>
        <b>{data.memberDays}</b>Day
      </div>
      <div className="ctr">
        <h2 style={{ fontSize: 20 }}>{data.displayName}</h2>
        <div className="sub">
          {data.email} · 🟢 {data.devices.total} device{data.devices.total === 1 ? '' : 's'} provisioned
          {data.devices.simulated && data.devices.total > 0 ? ' (simulated)' : ''}
        </div>
      </div>

      <div className="grid">
        <div>
          Username<b>{data.username}</b>
        </div>
        <div>
          Account Type<b>{data.accountType}</b>
        </div>
        <div>
          First Login<b>{shortDate(data.firstLogin)}</b>
        </div>
        <div>
          Expiry Date<b>{shortDate(data.expiresAt)}</b>
        </div>
      </div>

      <button
        type="button"
        className="btn"
        style={{ maxWidth: 420, alignSelf: 'center' }}
        onClick={() => navigate('/billing')}
      >
        Charge Account
      </button>

      {data.subscriptionStatus === 'simulated' && (
        <div className="inline" style={{ justifyContent: 'center' }}>
          <SimTag label="Simulated billing" />
          <span className="sub">No payment provider is connected yet.</span>
        </div>
      )}

      <div className="stack" style={{ maxWidth: 420, width: '100%', alignSelf: 'center' }}>
        <form className="send" onSubmit={rename}>
          <input
            aria-label="Display name"
            placeholder="Change your display name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" disabled={busy || name.trim().length < 2}>
            Save
          </button>
        </form>
        {actionError && <ErrorNote message={actionError} />}
        <button
          type="button"
          className="btn"
          style={{ background: 'linear-gradient(90deg,#8fa2c4,#6f82a6)', boxShadow: '0 8px 16px #6f82a640' }}
          onClick={() => void signOut()}
        >
          Sign out
        </button>
      </div>
    </>
  );
}
