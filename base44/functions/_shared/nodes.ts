/**
 * VPNNode helpers: the Docker exit servers the control plane manages.
 *
 * A node row carries its own management API URL and secret; when they are empty
 * the node served by NODE_AGENT_URL / NODE_AGENT_TOKEN answers instead. The
 * secret never leaves the backend — `toNodeView` is the only shape the browser
 * ever sees.
 */
import { ApiError } from './errors.ts';
import * as db from './supabase.ts';

export type Provider = 'Oracle' | 'DigitalOcean' | 'Vultr' | 'Hetzner' | 'AbsoluteHosting' | 'Custom';
export type NodeStatus = 'online' | 'degraded' | 'provisioning' | 'offline';

export const PROVIDERS: Provider[] = [
  'Oracle',
  'DigitalOcean',
  'Vultr',
  'Hetzner',
  'AbsoluteHosting',
  'Custom',
];

export type VpnNodeRow = {
  id: string;
  server_id: string | null;
  name: string;
  country_code: string;
  city: string;
  public_ip: string | null;
  wg_port: number;
  management_api_url: string | null;
  management_api_secret: string | null;
  provider: Provider;
  status: NodeStatus;
  cpu_load_percent: number;
  bandwidth_used_gb: number;
  bandwidth_limit_gb: number;
  latency_ms: number;
  active_peers_count: number;
  ai_health_score: number;
  webhook_key: string;
};

export type VpnNodeView = {
  id: string;
  serverId: string | null;
  name: string;
  countryCode: string;
  city: string;
  publicIp: string | null;
  wgPort: number;
  provider: Provider;
  status: NodeStatus;
  cpuLoadPercent: number;
  bandwidthUsedGb: number;
  bandwidthLimitGb: number;
  latencyMs: number;
  activePeersCount: number;
  aiHealthScore: number;
  /** True when the node answers on its own management API, not the shared agent. */
  hasManagementApi: boolean;
};

export function toNodeView(row: VpnNodeRow): VpnNodeView {
  return {
    id: row.id,
    serverId: row.server_id,
    name: row.name,
    countryCode: row.country_code,
    city: row.city,
    publicIp: row.public_ip,
    wgPort: row.wg_port,
    provider: row.provider,
    status: row.status,
    cpuLoadPercent: Number(row.cpu_load_percent),
    bandwidthUsedGb: Number(row.bandwidth_used_gb),
    bandwidthLimitGb: Number(row.bandwidth_limit_gb),
    latencyMs: row.latency_ms,
    activePeersCount: row.active_peers_count,
    aiHealthScore: row.ai_health_score,
    hasManagementApi: Boolean(row.management_api_url),
  };
}

export async function listNodes(): Promise<VpnNodeRow[]> {
  return db.select<VpnNodeRow>('vpn_nodes', 'select=*&order=ai_health_score.desc');
}

export async function findNode(id: string): Promise<VpnNodeRow> {
  const row = await db.selectOne<VpnNodeRow>('vpn_nodes', `id=eq.${db.eq(id)}&select=*`);
  if (!row) throw new ApiError('not_found', 'That node is not in the fleet.');
  return row;
}

/** Where a node's management API lives, falling back to the shared agent. */
export function managementUrlFor(node: VpnNodeRow): string | null {
  return node.management_api_url?.trim() || process.env.NODE_AGENT_URL?.trim() || null;
}

/** The credential for that API. Stays on the server, always. */
export function managementTokenFor(node: VpnNodeRow): string | null {
  return node.management_api_secret?.trim() || process.env.NODE_AGENT_TOKEN?.trim() || null;
}

/** The agent coordinates a peer call needs for this node. */
export function agentFor(node: VpnNodeRow): { agentUrl: string | null; agentToken: string | null } {
  return { agentUrl: managementUrlFor(node), agentToken: managementTokenFor(node) };
}

export type UseCase = 'General Privacy' | '4K Streaming' | 'Low-Ping Gaming' | 'Strict Censorship Bypass';

export const USE_CASES: UseCase[] = [
  'General Privacy',
  '4K Streaming',
  'Low-Ping Gaming',
  'Strict Censorship Bypass',
];

const REGION_CODES: Record<string, string[]> = {
  Africa: ['ZA', 'NG', 'KE', 'EG'],
  Europe: ['DE', 'GB', 'ES', 'FR', 'NL', 'TR', 'SE', 'PL'],
  Americas: ['US', 'CA', 'BR'],
  'Asia Pacific': ['AU', 'SG', 'JP', 'IN'],
};

const WEIGHTS: Record<UseCase, { health: number; cpu: number; bandwidth: number; latency: number }> = {
  'General Privacy': { health: 0.4, cpu: 0.25, bandwidth: 0.2, latency: 0.15 },
  '4K Streaming': { health: 0.25, cpu: 0.15, bandwidth: 0.4, latency: 0.2 },
  'Low-Ping Gaming': { health: 0.2, cpu: 0.2, bandwidth: 0.1, latency: 0.5 },
  'Strict Censorship Bypass': { health: 0.35, cpu: 0.25, bandwidth: 0.15, latency: 0.25 },
};

export type NodeScore = {
  node: VpnNodeRow;
  score: number;
  reasons: string[];
};

/**
 * Deterministic scoring: every weight is a real metric the node reported, so the
 * recommendation can be explained line by line instead of guessed.
 */
export function scoreNode(node: VpnNodeRow, useCase: UseCase, region: string): NodeScore {
  const weights = WEIGHTS[useCase];
  const cpu = Math.max(0, 1 - Number(node.cpu_load_percent) / 100);
  const limit = Number(node.bandwidth_limit_gb) || 1;
  const bandwidth = Math.max(0, 1 - Number(node.bandwidth_used_gb) / limit);
  const latency = Math.max(0, 1 - node.latency_ms / 250);
  const health = node.ai_health_score / 100;

  const regional = (REGION_CODES[region] ?? []).includes(node.country_code);
  const raw =
    health * weights.health + cpu * weights.cpu + bandwidth * weights.bandwidth + latency * weights.latency;
  const score = Math.round((raw * 0.9 + (regional ? 0.1 : 0)) * 100);

  const reasons = [
    `${node.latency_ms} ms measured latency`,
    `${Math.round(Number(node.cpu_load_percent))}% CPU load`,
    `${Math.round(bandwidth * 100)}% bandwidth headroom`,
    `${node.ai_health_score}/100 AI health score`,
  ];
  if (regional) reasons.push(`in your ${region} region`);

  return { node, score, reasons };
}

/** Nodes physically in a region, for a request that names one. */
export function nodesInRegion(nodes: VpnNodeRow[], region: string | null): VpnNodeRow[] {
  if (!region) return nodes;
  const codes = REGION_CODES[region] ?? [];
  return nodes.filter((node) => codes.includes(node.country_code));
}

/** Online nodes only, best first. A node the fleet marked degraded is skipped. */
export function rankNodes(nodes: VpnNodeRow[], useCase: UseCase, region: string): NodeScore[] {
  return nodes
    .filter((node) => node.status === 'online')
    .map((node) => scoreNode(node, useCase, region))
    .sort((a, b) => b.score - a.score);
}

/** Keeps ai_health_score honest when telemetry moves the other metrics. */
export function healthScoreFor(input: {
  cpu_load_percent: number;
  bandwidth_used_gb: number;
  bandwidth_limit_gb: number;
  latency_ms: number;
}): number {
  const limit = Number(input.bandwidth_limit_gb) || 1;
  const bandwidth = Math.max(0, 1 - Number(input.bandwidth_used_gb) / limit);
  const cpu = Math.max(0, 1 - Number(input.cpu_load_percent) / 100);
  const latency = Math.max(0, 1 - input.latency_ms / 250);
  return Math.round((cpu * 0.4 + bandwidth * 0.35 + latency * 0.25) * 100);
}

/** Status a telemetry push implies: degraded past the operator's thresholds. */
export function statusFor(input: {
  cpu_load_percent: number;
  bandwidth_used_gb: number;
  bandwidth_limit_gb: number;
}): NodeStatus {
  const limit = Number(input.bandwidth_limit_gb) || 1;
  if (input.cpu_load_percent > 85 || input.bandwidth_used_gb / limit > 0.95) return 'degraded';
  return 'online';
}
