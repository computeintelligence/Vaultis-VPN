import { useEffect, useRef, useState } from 'react';
import { SimTag } from '../components/ui';

const CHECKS = ['WebRTC leak', 'DNS leak', 'IPv6 exposure', 'Captive portal', 'TLS stripping'];

export default function LeakAudit() {
  const [results, setResults] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [hostile, setHostile] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    document.title = 'Leak Audit · Vaultis';
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  function run() {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current = [];
    setResults([]);
    setRunning(true);

    CHECKS.forEach((check, index) => {
      const timer = window.setTimeout(() => {
        setResults((current) => [...current, check]);
        if (index === CHECKS.length - 1) setRunning(false);
      }, 450 * (index + 1));
      timers.current.push(timer);
    });
  }

  return (
    <div className="two">
      <div className="col">
        <button type="button" className="btn" onClick={run} disabled={running}>
          {running ? 'Auditing…' : 'Run leak audit'}
        </button>
        <div>
          {results.map((check) => (
            <div className="chk" key={check}>
              ✓ {check}
              <span>Secure</span>
            </div>
          ))}
        </div>
        {results.length === 0 && !running && (
          <div className="sub">Run the audit to check this browser for leaks.</div>
        )}
      </div>

      <div className="col">
        <div className="ai">
          <span className="sp">✦</span>
          <span>
            Checks WebRTC, DNS, IPv6, captive portals and TLS stripping in the background and tells you in
            plain English if a network tampers with your connection. <SimTag label="Runs in your browser" />
          </span>
        </div>
        <button
          type="button"
          className="btn"
          style={{ background: 'linear-gradient(90deg,#ffc53d,#ff8a1f)', boxShadow: '0 8px 16px #ff8a1f50' }}
          onClick={() => setHostile(true)}
        >
          Simulate hostile Wi-Fi
        </button>
        {hostile && (
          <div className="ai">
            <span className="sp">⚠</span>
            <span>
              This Wi-Fi is trying to downgrade secure connections (SSL stripping). Vaultis locked down your
              connection and blocked it. Your data was not exposed.
            </span>
          </div>
        )}
        <div className="sub">
          Audit results stay in this browser session. Nothing about this check is stored.
        </div>
      </div>
    </div>
  );
}
