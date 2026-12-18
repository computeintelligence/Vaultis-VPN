import { useEffect, useRef, useState } from 'react';
import { api, describeError, type Activity } from '../api/vaultis';
import { ErrorNote, Loading, SimTag, Toggle } from '../components/ui';
import { useApi } from '../hooks/useApi';

const ACTIVITIES: Activity[] = ['Browsing', '4K streaming', 'Gaming'];

export default function Servers() {
  const [activity, setActivity] = useState<Activity | null>(null);
  const list = useApi(() => api.listServers(activity ?? undefined), [activity]);
  const [actionError, setActionError] = useState<string | null>(null);
  const step = useRef(0);

  useEffect(() => {
    document.title = 'Servers · Vaultis';
  }, []);

  useEffect(() => {
    if (list.data && activity === null) setActivity(list.data.activity);
  }, [list.data, activity]);

  async function changeActivity(next: Activity) {
    setActivity(next);
    setActionError(null);
    try {
      await api.saveServerPreference({ activity: next });
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  async function toggleMultiHop(next: boolean) {
    setActionError(null);
    try {
      await api.saveServerPreference({ multiHop: next });
      list.reload();
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  async function pick(id: string) {
    if (!list.data) return;
    const preference = list.data.preference;
    let entryServerId = preference.entryServerId ?? 'fra-1';
    let exitServerId = preference.exitServerId ?? 'lon-1';

    if (preference.multiHop && step.current % 2 === 1) {
      if (id !== entryServerId) exitServerId = id;
    } else {
      // Keep entry and exit distinct: picking the current exit as the new entry swaps them.
      if (preference.multiHop && id === exitServerId) exitServerId = entryServerId;
      entryServerId = id;
    }
    step.current += 1;
    setActionError(null);

    try {
      await api.saveServerPreference({ entryServerId, exitServerId });
      list.reload();
    } catch (cause) {
      setActionError(describeError(cause));
    }
  }

  if (list.loading && !list.data) return <Loading lines={3} />;
  if (list.error && !list.data) return <ErrorNote message={list.error} onRetry={list.reload} />;
  if (!list.data) return null;

  const { servers, preference, recommended } = list.data;
  const entryId = preference.entryServerId;
  const exitId = preference.exitServerId;

  return (
    <div className="two">
      <div className="col">
        <div className="ai">
          <span className="sp">✦</span>
          <span>
            AI recommends <b>{recommended}</b> right now. Ranked by load, packet loss, BGP congestion and
            peak-hour history. <SimTag label="Simulated telemetry" />
          </span>
        </div>

        <div className="row">
          <span className="grow">
            <strong>Multi-hop</strong>
            <small>Route through two servers in different jurisdictions</small>
          </span>
          <Toggle label="Multi-hop" on={preference.multiHop} onChange={(next) => void toggleMultiHop(next)} />
        </div>

        {preference.multiHop && (
          <div className="ai">
            <span className="sp">⛓</span>
            <span>
              Entry <b>{servers.find((server) => server.id === entryId)?.city ?? '—'}</b> → Exit{' '}
              <b>{servers.find((server) => server.id === exitId)?.city ?? '—'}</b>. Tap a server to set entry,
              then a second to set exit.
            </span>
          </div>
        )}

        <div className="seg" role="group" aria-label="Activity">
          {ACTIVITIES.map((option) => (
            <button
              key={option}
              type="button"
              className={option === (activity ?? list.data?.activity) ? 'on' : ''}
              aria-pressed={option === (activity ?? list.data?.activity)}
              onClick={() => void changeActivity(option)}
            >
              {option}
            </button>
          ))}
        </div>

        {actionError && <ErrorNote message={actionError} />}
      </div>

      <div className="col">
        {servers.map((server) => {
          const selected = server.id === entryId || (preference.multiHop && server.id === exitId);
          const role = preference.multiHop
            ? server.id === exitId
              ? ' · exit'
              : server.id === entryId
                ? ' · entry'
                : ''
            : '';
          return (
            <button
              key={server.id}
              type="button"
              className={`srv${selected ? ' sel' : ''}`}
              aria-pressed={selected}
              onClick={() => void pick(server.id)}
            >
              <span className="fl">{server.flag}</span>
              <span className="n">
                {server.city}
                <small>
                  {server.ramOnly ? 'RAM-only · ' : ''}
                  {server.latencyMs} ms{role}
                  {server.status !== 'online' ? ` · ${server.status}` : ''}
                </small>
              </span>
              <span className={`bars${server.bars < 4 ? ' w' : ''}`} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="rad" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
