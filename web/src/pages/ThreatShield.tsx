import { useEffect, useState } from 'react';
import { api, describeError, type ThreatVerdict } from '../api/vaultis';
import { ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { addThreatEvent } from '../session/store';

const CATEGORY_LABEL: Record<string, string> = {
  phishing: 'Phishing',
  malware: 'Malware',
  tracker: 'Tracker',
  zero_day_anomaly: 'Zero-day',
};

export default function ThreatShield() {
  const stats = useApi(() => api.getThreatStats());
  const feed = useApi(() => api.getThreatFeed());
  const [domain, setDomain] = useState('');
  const [verdict, setVerdict] = useState<ThreatVerdict | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    document.title = 'Threat Shield · Vaultis';
  }, []);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    const target = domain.trim();
    if (!target || busy) return;
    setBusy(true);
    setCheckError(null);
    setVerdict(null);
    try {
      const result = await api.classifyDomain(target);
      setVerdict(result);
      if (result.verdict === 'blocked') {
        addThreatEvent(result.domain, result.category);
        stats.reload();
        feed.reload();
      }
      setDomain('');
    } catch (cause) {
      setCheckError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

  const entries = (feed.data?.entries ?? []).filter((entry) => filter === 'all' || entry.category === filter);
  const countFor = (category: string) =>
    feed.data?.byCategory.find((row) => row.category === category)?.count ?? 0;

  return (
    <>
      {stats.loading && !stats.data ? (
        <Loading lines={1} />
      ) : stats.error && !stats.data ? (
        <ErrorNote message={stats.error} onRetry={stats.reload} />
      ) : (
        <>
          <div className="stat">
            <div>
              <b>{stats.data?.node.blockedQueries ?? 0}</b>blocked on the node
            </div>
            <div>
              <b>{stats.data?.node.blocklist ?? 0}</b>blocked domains
            </div>
            <div>
              <b>{stats.data?.dnsCheckMs ?? '—'} ms</b>DNS answer
            </div>
          </div>
          <div className="sub">
            {stats.data?.node.reachable && stats.data.node.enabled
              ? `Ads and trackers are refused by DNS on the ${stats.data.node.city ?? 'Vaultis'} node, for every device connected through its tunnel. Counted since the node started.`
              : 'The node did not report its resolver, so nothing is being blocked right now.'}
          </div>
        </>
      )}

      <div className="h3">AI Threat Shield · last 7 days</div>
      <div className="stat">
        <div>
          <b>{feed.data?.total ?? 0}</b>verdicts blocked
        </div>
        <div>
          <b>{countFor('phishing')}</b>phishing
        </div>
        <div>
          <b>{countFor('malware')}</b>malware
        </div>
        <div>
          <b>{countFor('tracker')}</b>trackers
        </div>
        <div>
          <b>{countFor('zero_day_anomaly')}</b>zero-day
        </div>
      </div>

      <div className="two">
        <div className="col">
          <div className="inline">
            <div className="fld growx">
              <label htmlFor="threat-filter">Category</label>
              <select id="threat-filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="all">All categories</option>
                <option value="phishing">Phishing</option>
                <option value="malware">Malware</option>
                <option value="tracker">Tracker</option>
                <option value="zero_day_anomaly">Zero-day</option>
              </select>
            </div>
          </div>

          {feed.loading && !feed.data ? (
            <Loading lines={2} />
          ) : feed.error && !feed.data ? (
            <ErrorNote message={feed.error} onRetry={feed.reload} />
          ) : entries.length === 0 ? (
            <div className="state">
              <span className="sp">✦</span>
              <span>
                Nothing recorded for this filter yet. Every domain the AI shield blocks for your account appears
                here for seven days.
              </span>
            </div>
          ) : (
            <div className="scrollx">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Category</th>
                    <th>Confidence</th>
                    <th>Blocked</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <b>{entry.domain}</b>
                      </td>
                      <td>{CATEGORY_LABEL[entry.category] ?? entry.category}</td>
                      <td>{Math.round(entry.confidence * 100)}%</td>
                      <td>{entry.blockedAt.slice(0, 16).replace('T', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="col">
          <div className="h3">How it decides</div>
          <div className="ai">
            <span className="sp">✦</span>
            <span>
              Our DNS resolver scores domain structure, certificate anomalies and registration age in
              milliseconds, so new phishing and command-and-control sites are caught before they reach any public
              list. <SimTag label="Verdict only" />
            </span>
          </div>

          <form className="send" onSubmit={check}>
            <input
              aria-label="Domain to test"
              placeholder="e.g. paypa1-login.top"
              value={domain}
              onChange={(event) => setDomain(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Test'}
            </button>
          </form>

          {checkError && <ErrorNote message={checkError} />}

          {verdict && (
            <div className={`state${verdict.verdict === 'blocked' ? ' err' : ' ok'}`}>
              <span className="sp">{verdict.verdict === 'blocked' ? '⚠' : '✓'}</span>
              <span>
                <b>{verdict.domain}</b> — {verdict.category}. {verdict.reason}{' '}
                {verdict.enforced ? '' : 'The verdict is real; it is not pushed to the node, which blocks its own list.'}
              </span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
