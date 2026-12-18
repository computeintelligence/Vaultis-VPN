import { useEffect, useState } from 'react';
import { api, describeError } from '../api/vaultis';
import { Empty, ErrorNote, Loading, Toggle } from '../components/ui';
import { useApi } from '../hooks/useApi';

export default function SplitTunnel() {
  const { data, loading, error, reload, setData } = useApi(() => api.getSplitTunnel());
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Split Tunnel · Vaultis';
  }, []);

  async function toggle(appId: string, next: boolean) {
    if (!data) return;
    setActionError(null);
    try {
      await api.saveSplitTunnel({ appId, throughVpn: next });
      setData({
        ...data,
        apps: data.apps.map((app) => (app.appId === appId ? { ...app, throughVpn: next } : app)),
      });
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  if (loading && !data) return <Loading lines={3} />;
  if (error && !data) return <ErrorNote message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <div className="ai">
        <span className="sp">✦</span>
        <span>Turn an app off to let it use your local network directly.</span>
      </div>

      {actionError && <ErrorNote message={actionError} />}

      {data.apps.length === 0 ? (
        <Empty>No apps yet. Your apps appear here once your device reports them.</Empty>
      ) : (
        <div>
          {data.apps.map((app) => (
            <div className="app-r" key={app.appId}>
              <i style={{ background: app.color }} aria-hidden="true">
                {app.glyph}
              </i>
              <span>{app.label}</span>
              <Toggle
                label={`${app.label} through VPN`}
                on={app.throughVpn}
                onChange={(next) => void toggle(app.appId, next)}
              />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
