import { useEffect, useState } from 'react';
import { api, describeError, type ThreatVerdict } from '../api/vaultis';
import { ErrorNote, Loading, SimTag } from '../components/ui';
import { useApi } from '../hooks/useApi';
import { addThreatEvent, useThreatEvents } from '../session/store';

const CATEGORY_TONE: Record<string, string> = {
  Phishing: 'r',
  'Malware C2': 'r',
  Tracker: 'o',
  'New domain': 'o',
  Clean: 'g',
};

export default function ThreatShield() {
  const stats = useApi(() => api.getThreatStats());
  const events = useThreatEvents();
  const [domain, setDomain] = useState('');
  const [verdict, setVerdict] = useState<ThreatVerdict | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      }
      setDomain('');
    } catch (cause) {
      setCheckError(describeError(cause));
    } finally {
      setBusy(false);
    }
  }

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

      <div className="two">
        <div className="col">
          <div className="h3">Live feed</div>
          <div className="sub">
            {stats.data?.blockedToday ?? 0} AI verdicts today · {stats.data?.zeroDay ?? 0} zero-day
          </div>
          <div className="log">
            {events.length === 0 ? (
              <div>
                Nothing blocked in this session yet<em className="g">quiet</em>
              </div>
            ) : (
              events.map((event) => (
                <div key={event.id}>
                  {event.domain}
                  <em className={CATEGORY_TONE[event.category] ?? 'o'}>{event.category}</em>
                </div>
              ))
            )}
          </div>
          <div className="sub">This feed lives only in this browser session and is never sent to a server.</div>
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
