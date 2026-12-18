/**
 * Node-agent adapter.
 *
 * Tunnel provisioning is done by the agent running on each VPN node
 * (`node-agent/server.mjs`). In live mode (NODE_AGENT_MODE=live) every call goes
 * to that agent over HTTP and the answer comes from `wg` on the node itself: a
 * peer is confirmed only when the node lists it, and a tunnel is only "up" when
 * the node reports a handshake.
 *
 * Simulated mode stays available for development without a node
 * (NODE_AGENT_MODE=simulated): it returns plausible data but always reports
 * `confirmed: false` and `simulated: true`, so no screen can claim a device is
 * protected.
 */
import { ApiError } from './errors.ts';

export type NodeAgentMode = 'simulated' | 'live';

export type PeerSpec = {
  deviceId: string;
  publicKey: string;
  assignedIp: string;
  serverId: string;
  endpointHost: string;
  endpointPort: number;
  /** Per-server agent URL; falls back to NODE_AGENT_URL. */
  agentUrl?: string | null;
  /** Per-node management token; falls back to NODE_AGENT_TOKEN. */
  agentToken?: string | null;
};

export type PeerState = {
  deviceId: string;
  serverId: string;
  /** True only when a real node acknowledged the peer. */
  confirmed: boolean;
  simulated: boolean;
  /** ISO timestamp of the node's latest handshake with this peer, if any. */
  handshake: string | null;
  /** The node's real WireGuard public key, used to build the client config. */
  serverPublicKey: string | null;
  /** The node's real egress address, so the exit shown is not invented. */
  exitIp: string | null;
  /** The node's own city, so the screen can name where traffic really exits. */
  nodeCity: string | null;
  /** The node's ad/tracker resolver inside the tunnel, when it runs one. */
  dnsAddress: string | null;
};

/** Real numbers from the node's DNS blocker (ads and trackers). */
export type DnsShield = {
  /** True when the node answered at all. */
  reachable: boolean;
  enabled: boolean;
  address: string | null;
  city: string | null;
  blocklist: number;
  blockedQueries: number;
  topBlocked: { domain: string; count: number }[];
  latencyMs: number | null;
  /** The node's egress address: the IP a connected device is seen as. */
  egressIp: string | null;
};

export type FleetNode = {
  serverId: string;
  city: string;
  loadPct: number;
  status: 'online' | 'degraded' | 'offline';
  peers: number;
};

export type OpsAction = 'traffic_spike' | 'node_failure' | 'port_scan';

export type OpsOutcome = {
  action: OpsAction;
  steps: { message: string; outcome: 'agent' | 'done' | 'isolated' }[];
  simulated: boolean;
};

export function mode(): NodeAgentMode {
  return process.env.NODE_AGENT_MODE === 'live' ? 'live' : 'simulated';
}

export function isSimulated(): boolean {
  return mode() === 'simulated';
}

function agentUrlFor(spec: { agentUrl?: string | null }): string {
  const url = spec.agentUrl?.trim() || process.env.NODE_AGENT_URL?.trim() || '';
  if (!url) {
    throw new ApiError('service_unavailable', 'No node agent is configured for that server.');
  }
  return url.replace(/\/+$/, '');
}

type AgentPeer = {
  publicKey: string;
  latestHandshakeSec: number;
};

type AgentSnapshot = {
  publicKey: string | null;
  egressIp: string | null;
  city: string | null;
  dnsAddress: string | null;
  peers: AgentPeer[];
};

/** One call to a node agent. Never leaks the token or the raw upstream body. */
async function agentFetch<T>(
  baseUrl: string,
  path: string,
  init?: RequestInit,
  tokenOverride?: string | null,
): Promise<T> {
  const token = tokenOverride?.trim() || process.env.NODE_AGENT_TOKEN || '';
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(6000),
    });
  } catch {
    throw new ApiError('service_unavailable', 'The VPN node did not answer. Try again in a moment.');
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) {
    throw new ApiError(
      response.status === 401 ? 'service_unavailable' : 'upstream_error',
      response.status === 401
        ? 'The VPN node rejected the control-plane credentials.'
        : `The VPN node refused the request${body?.error ? `: ${body.error}` : '.'}`,
    );
  }
  return body;
}

async function snapshot(spec: { agentUrl?: string | null; agentToken?: string | null }): Promise<AgentSnapshot> {
  const base = agentUrlFor(spec);
  const [state, health] = await Promise.all([
    agentFetch<{ publicKey: string | null; peers: AgentPeer[] }>(base, '/peers', undefined, spec.agentToken),
    agentFetch<{
      publicKey: string | null;
      egressIp: string | null;
      city: string | null;
      dns: { address: string; blocklist: number } | null;
    }>(base, '/health', undefined, spec.agentToken).catch(() => null),
  ]);
  return {
    publicKey: state.publicKey ?? health?.publicKey ?? null,
    egressIp: health?.egressIp ?? null,
    city: health?.city ?? null,
    dnsAddress: health?.dns?.address ?? null,
    peers: state.peers,
  };
}

function toState(spec: PeerSpec, snap: AgentSnapshot): PeerState {
  const peer = snap.peers.find((entry) => entry.publicKey === spec.publicKey) ?? null;
  return {
    deviceId: spec.deviceId,
    serverId: spec.serverId,
    confirmed: peer !== null,
    simulated: false,
    handshake: peer && peer.latestHandshakeSec > 0 ? new Date(peer.latestHandshakeSec * 1000).toISOString() : null,
    serverPublicKey: snap.publicKey,
    exitIp: snap.egressIp,
    nodeCity: snap.city,
    dnsAddress: snap.dnsAddress,
  };
}

function simulatedState(spec: PeerSpec): PeerState {
  return {
    deviceId: spec.deviceId,
    serverId: spec.serverId,
    confirmed: false,
    simulated: true,
    handshake: null,
    serverPublicKey: null,
    exitIp: null,
    nodeCity: null,
    dnsAddress: null,
  };
}

export async function provisionPeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'live') {
    const base = agentUrlFor(spec);
    await agentFetch(
      base,
      '/peers',
      {
        method: 'POST',
        body: JSON.stringify({ publicKey: spec.publicKey, allowedIp: spec.assignedIp }),
      },
      spec.agentToken,
    );
    const state = toState(spec, await snapshot(spec));
    if (!state.confirmed) {
      throw new ApiError('upstream_error', 'The VPN node did not keep the peer it was given.');
    }
    return state;
  }
  return simulatedState(spec);
}

export async function revokePeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'live') {
    const base = agentUrlFor(spec);
    await agentFetch(
      base,
      `/peers/${encodeURIComponent(spec.publicKey)}`,
      { method: 'DELETE' },
      spec.agentToken,
    );
    return toState(spec, await snapshot(spec));
  }
  return simulatedState(spec);
}

/**
 * Asks the node whether this peer is provisioned and, if it is not, provisions
 * it. `handshake` is set only when the node has actually completed a handshake.
 */
export async function connectPeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'simulated') return simulatedState(spec);
  const current = toState(spec, await snapshot(spec));
  if (current.confirmed) return current;
  return provisionPeer(spec);
}

/** Read-only: what the node says about this peer right now. Never provisions. */
export async function readPeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'simulated') return simulatedState(spec);
  return toState(spec, await snapshot(spec));
}

const NO_DNS_SHIELD: DnsShield = {
  reachable: false,
  enabled: false,
  address: null,
  city: null,
  blocklist: 0,
  blockedQueries: 0,
  topBlocked: [],
  latencyMs: null,
  egressIp: null,
};

/**
 * The node's own DNS blocker, as it reports itself. Ads and trackers are
 * answered with 0.0.0.0 for every device connected through the node, so the
 * counts here are queries that were really refused — not a simulated feed.
 */
export async function dnsShield(): Promise<DnsShield> {
  if (mode() === 'simulated') return NO_DNS_SHIELD;
  try {
    const base = agentUrlFor({});
    const [stats, health] = await Promise.all([
      agentFetch<{
        enabled: boolean;
        address: string | null;
        city: string | null;
        blocklist: number;
        blockedQueries: number;
        topBlocked: { domain: string; count: number }[];
        latencyMs: number | null;
      }>(base, '/dns/stats'),
      agentFetch<{ egressIp: string | null }>(base, '/health').catch(() => null),
    ]);
    return {
      reachable: true,
      enabled: stats.enabled,
      address: stats.address,
      city: stats.city ?? null,
      blocklist: stats.blocklist ?? 0,
      blockedQueries: stats.blockedQueries ?? 0,
      topBlocked: stats.topBlocked ?? [],
      latencyMs: stats.latencyMs ?? null,
      egressIp: health?.egressIp ?? null,
    };
  } catch {
    return NO_DNS_SHIELD;
  }
}

/** Real node health for the operator console. */
export async function fleet(
  nodes: { id: string; city: string; load_pct: number; status: string; agent_url?: string | null }[],
): Promise<FleetNode[]> {
  if (mode() === 'simulated') {
    return nodes.map((node) => ({
      serverId: node.id,
      city: node.city,
      loadPct: node.load_pct,
      status: (node.status as FleetNode['status']) ?? 'online',
      peers: 0,
    }));
  }
  // One agent can back several catalogue rows in a single-node deployment, so
  // the console reports each real node once, under the name it reports itself.
  const byAgent = new Map<string, (typeof nodes)[number]>();
  const unresolved: (typeof nodes)[number][] = [];
  for (const node of nodes) {
    try {
      const url = agentUrlFor({ agentUrl: node.agent_url });
      if (!byAgent.has(url)) byAgent.set(url, node);
    } catch {
      unresolved.push(node);
    }
  }

  const live = await Promise.all(
    [...byAgent.entries()].map(async ([url, node]) => {
      try {
        const health = await agentFetch<{ peers: number; capacity: number; city: string | null }>(url, '/health');
        const capacity = health.capacity || 250;
        return {
          serverId: node.id,
          city: health.city ?? node.city,
          loadPct: Math.min(100, Math.round((health.peers / capacity) * 100)),
          status: 'online' as const,
          peers: health.peers,
        };
      } catch {
        return { serverId: node.id, city: node.city, loadPct: 0, status: 'offline' as const, peers: 0 };
      }
    }),
  );

  const missing = unresolved.map((node) => ({
    serverId: node.id,
    city: node.city,
    loadPct: 0,
    status: 'offline' as const,
    peers: 0,
  }));

  return [...live, ...missing];
}

/**
 * Autonomous-agent drills. These are scenarios for operators to watch, not
 * actions on the fleet, so they stay simulated and say so.
 */
export function runOpsAction(action: OpsAction): OpsOutcome {
  const steps: OpsOutcome['steps'] =
    action === 'traffic_spike'
      ? [
          { message: 'London load at 93%', outcome: 'agent' },
          { message: 'Scaling agent: provisioning London-2 via Terraform, keys set', outcome: 'done' },
        ]
      : action === 'node_failure'
        ? [
            { message: 'Sydney peering degraded, blacklisted by a streaming service', outcome: 'agent' },
            { message: 'Self-heal: users drained to Sydney-backup, IP cycled', outcome: 'done' },
          ]
        : [
            {
              message: 'Outbound port scan from session #a91f. Session isolated, no identity logged, others unaffected',
              outcome: 'isolated',
            },
          ];

  return { action, steps, simulated: true };
}
