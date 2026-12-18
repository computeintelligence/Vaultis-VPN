/**
 * Node-agent adapter.
 *
 * Tunnel provisioning is done by an agent running on each VPN node. Until real
 * nodes exist the adapter runs in simulated mode (NODE_AGENT_MODE=simulated):
 * it returns plausible handshake data but always reports `confirmed: false` and
 * `simulated: true`, so no screen can honestly claim a device is protected.
 * Switching to a live agent means implementing the two `live*` calls only.
 */
export type NodeAgentMode = 'simulated' | 'live';

export type PeerSpec = {
  deviceId: string;
  publicKey: string;
  assignedIp: string;
  serverId: string;
  endpointHost: string;
  endpointPort: number;
};

export type PeerState = {
  deviceId: string;
  serverId: string;
  /** True only when a real node acknowledged the peer. */
  confirmed: boolean;
  simulated: boolean;
  handshake: string | null;
};

export type FleetNode = {
  serverId: string;
  city: string;
  loadPct: number;
  status: 'online' | 'degraded' | 'offline';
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

export async function provisionPeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'live') {
    // A live agent would POST the peer to the node and wait for its ack.
    throw new Error('Live node agent is not implemented yet.');
  }
  return {
    deviceId: spec.deviceId,
    serverId: spec.serverId,
    confirmed: false,
    simulated: true,
    handshake: null,
  };
}

export async function revokePeer(spec: PeerSpec): Promise<PeerState> {
  if (mode() === 'live') {
    throw new Error('Live node agent is not implemented yet.');
  }
  return {
    deviceId: spec.deviceId,
    serverId: spec.serverId,
    confirmed: false,
    simulated: true,
    handshake: null,
  };
}

export async function connectPeer(spec: PeerSpec): Promise<PeerState> {
  return provisionPeer(spec);
}

/** Simulated fleet snapshot for the operator console. */
export function fleet(nodes: { id: string; city: string; load_pct: number; status: string }[]): FleetNode[] {
  return nodes.map((node) => ({
    serverId: node.id,
    city: node.city,
    loadPct: node.load_pct,
    status: (node.status as FleetNode['status']) ?? 'online',
  }));
}

/** Simulated autonomous-agent run. Every step is reported as simulated. */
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
