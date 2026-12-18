import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, describeError, type DeviceTunnel, type ThreatStats } from '../api/vaultis';
import { ErrorNote } from '../components/ui';

/**
 * `note` is a measured fact that is expected outside a tunnel (this browser's
 * own address, its own resolver). Only `fail` means something is actually
 * leaking: a second address, or the node's resolver not being used when the
 * traffic does leave through the node.
 */
type CheckState = 'pass' | 'fail' | 'note' | 'unknown';
type Check = { id: string; label: string; value: string; state: CheckState };

type Audit = {
  publicIp: string | null;
  ipv6: string | null;
  webrtcIp: string | null;
  dns: { ip: string | null; name: string | null } | null;
  node: ThreatStats['node'] | null;
  /** The caller's devices as the node itself reports them. */
  devices: DeviceTunnel[];
  checks: Check[];
  /** True only when the address the world sees is the VPN node's own exit. */
  tunneled: boolean | null;
};

function since(seconds: number | null): string {
  if (seconds === null) return 'no handshake';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

type WebRtc = { external: string | null; gathered: number };

async function getJson<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * The address a page could learn from a STUN round trip. A real WebRTC leak is
 * a second address appearing here that the HTTP check did not see; when ICE
 * gathers nothing at all the result is inconclusive, not clean.
 */
function webrtcAddress(): Promise<WebRtc> {
  if (typeof RTCPeerConnection === 'undefined') return Promise.resolve({ external: null, gathered: 0 });
  return new Promise((resolve) => {
    let settled = false;
    let external: string | null = null;
    let gathered = 0;
    let peer: RTCPeerConnection;
    try {
      peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    } catch {
      resolve({ external: null, gathered: 0 });
      return;
    }
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        peer.close();
      } catch {
        // already closed
      }
      resolve({ external, gathered });
    };
    const timer = window.setTimeout(finish, 5000);
    peer.onicecandidate = (event) => {
      const candidate = event.candidate?.candidate;
      if (!candidate) {
        window.clearTimeout(timer);
        finish();
        return;
      }
      gathered += 1;
      const parts = candidate.split(' ');
      const address = parts[4];
      const type = parts[7];
      if (type === 'srflx' && address) external = address;
    };
    peer.createDataChannel('probe');
    void peer
      .createOffer()
      .then((offer) => peer.setLocalDescription(offer))
      .catch(() => {
        window.clearTimeout(timer);
        finish();
      });
  });
}

export default function LeakAudit() {
  const navigate = useNavigate();
  const [audit, setAudit] = useState<Audit | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    document.title = 'Leak Audit · Vaultis';
  }, []);

  const run = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const [v4, v6, webrtc, dnsAnswer, stats, status] = await Promise.all([
        getJson<{ ip: string }>('https://api.ipify.org?format=json'),
        getJson<{ ip: string }>('https://api64.ipify.org?format=json'),
        webrtcAddress(),
        getJson<{ dns: { ip: string; geo: string } }>('https://edns.ip-api.com/json'),
        api.getThreatStats().catch(() => null),
        api.getTunnelStatus().catch(() => null),
      ]);

      const publicIp = v4?.ip?.trim() || null;
      const ipv6 = v6?.ip?.includes(':') ? v6.ip.trim() : null;
      const dns = dnsAnswer?.dns?.ip ? { ip: dnsAnswer.dns.ip, name: dnsAnswer.dns.geo ?? null } : null;
      const node = stats?.node ?? null;
      const exit = node?.egressIp ?? null;
      const tunneled = publicIp && exit ? publicIp === exit : null;

      // A second address is a real leak. The same address HTTP already showed
      // is not: WebRTC revealed nothing new, so outside a tunnel it is a note.
      const webrtcState: CheckState =
        webrtc.gathered === 0
          ? 'unknown'
          : !webrtc.external
            ? 'pass'
            : webrtc.external === publicIp
              ? tunneled
                ? 'pass'
                : 'note'
              : 'fail';

      const checks: Check[] = [
        {
          id: 'public',
          label: 'Public IP',
          value: publicIp
            ? tunneled
              ? `${publicIp} · the node's exit address`
              : `${publicIp} · this browser's own address, visible to every site`
            : 'the check service could not be reached',
          state: publicIp ? (tunneled ? 'pass' : 'note') : 'unknown',
        },
        {
          id: 'webrtc',
          label: 'WebRTC',
          value:
            webrtc.gathered === 0
              ? 'ICE gathering returned nothing, so this is unchecked'
              : webrtc.external
                ? webrtc.external === publicIp
                  ? `reveals ${webrtc.external}, the same address as HTTP`
                  : `reveals ${webrtc.external}, a second address`
                : 'no external address gathered',
          state: webrtcState,
        },
        {
          id: 'ipv6',
          label: 'IPv6',
          value: !v6
            ? 'the IPv6 probe did not answer'
            : ipv6
              ? tunneled
                ? `${ipv6} · exposed through the tunnel`
                : `${ipv6} · this browser's own address`
              : 'no IPv6 address returned',
          state: !v6 ? 'unknown' : ipv6 ? (tunneled ? 'fail' : 'note') : 'pass',
        },
        {
          id: 'dns',
          label: 'DNS resolver',
          value: dns
            ? exit && dns.ip === exit
              ? `${dns.name ?? 'resolver'} · answered on the node`
              : `${dns.name ?? 'resolver'} · ${dns.ip} answers your lookups`
            : 'the resolver check could not be reached',
          state: dns ? (exit && dns.ip === exit ? 'pass' : tunneled ? 'fail' : 'note') : 'unknown',
        },
      ];

      setAudit({
        publicIp,
        ipv6,
        webrtcIp: webrtc.external,
        dns,
        node,
        devices: status?.devices ?? [],
        checks,
        tunneled,
      });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  const node = audit?.node ?? null;

  return (
    <div className="two">
      <div className="col">
        {error && <ErrorNote message={error} onRetry={run} />}

        {audit?.tunneled === true && (
          <div className="state ok">
            <span className="sp">✓</span>
            <span>
              <b>Tunneled.</b> Sites see {audit.node?.egressIp}, the address of the {audit.node?.city ?? 'Vaultis'}{' '}
              node. Your own address is not visible to them.
            </span>
          </div>
        )}

        {audit?.tunneled === false && (
          <div className="state">
            <span className="sp">✦</span>
            <span>
              <b>No tunnel on this browser.</b> Sites see {audit.publicIp} — this browser&apos;s own address — so
              nothing here is hidden from them. That is expected: a browser tab cannot tunnel itself. Your devices get
              a WireGuard configuration instead.
            </span>
          </div>
        )}

        {audit?.tunneled === null && (
          <div className="state">
            <span className="sp">✦</span>
            <span>
              The browser&apos;s address could not be compared with the node, so the result is unknown rather than
              safe.
            </span>
          </div>
        )}

        {running && !audit && <div className="sub">Asking a public IP echo service what it sees…</div>}

        <div>
          {(audit?.checks ?? []).map((check) => (
            <div className="chk" key={check.id}>
              {check.state === 'fail' ? '⚠' : check.state === 'pass' ? '✓' : '·'} {check.label}
              <span className={check.state === 'fail' ? 'bad' : check.state === 'pass' ? '' : 'warn'}>
                {check.value}
              </span>
            </div>
          ))}
        </div>

        <button type="button" className="btn" onClick={run} disabled={running}>
          {running ? 'Checking…' : 'Run check again'}
        </button>
      </div>

      <div className="col">
        <div className="ai">
          <span className="sp">✦</span>
          <span>
            This check is measured, not scripted: it reads the address a public echo service sees, asks a STUN server
            what a page could learn about you, and compares both with the exit address the VPN node reports.
          </span>
        </div>

        <div className="h3">A browser tab cannot tunnel itself</div>
        <div className="sub">
          A VPN protects a device, not a web page. This app issues a WireGuard configuration — import it into the
          WireGuard app on your phone, laptop or router and that device&apos;s traffic leaves from the node instead.
          Until then this page, and the browser you are reading it in, keep your own address.
        </div>
        <button type="button" className="row" onClick={() => navigate('/devices')}>
          <span className="grow">
            <small>Next step</small>
            <strong>Get a tunnel configuration</strong>
          </span>
          ›
        </button>

        {audit && audit.devices.length > 0 && (
          <div>
            <div className="h3">Your devices</div>
            {audit.devices.map((device) => (
              <div className="chk" key={device.id}>
                {device.connected ? '✓' : '·'} {device.name}
                <span className={device.connected ? '' : 'warn'}>
                  {device.connected
                    ? `tunnelling through ${device.nodeCity ?? 'the node'} · exits as ${
                        device.exitIp ?? 'an unknown address'
                      } · handshake ${since(device.handshakeSec)}`
                    : `not connected — import its configuration${device.nodeCity ? ` for ${device.nodeCity}` : ''}`}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="sub">
          {node?.reachable
            ? `Ad blocking: ${node.blocklist} domains refused by the node's resolver, ${node.blockedQueries} queries blocked since it started.`
            : 'The node did not report its resolver, so ad blocking is not in effect right now.'}{' '}
          Nothing about this check is stored.
        </div>
      </div>
    </div>
  );
}
