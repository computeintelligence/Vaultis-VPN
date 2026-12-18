import { ApiError } from './errors.ts';
import * as db from './supabase.ts';

export type ServerRow = {
  id: string;
  city: string;
  country_code: string;
  flag: string;
  region: string;
  load_pct: number;
  latency_ms: number;
  ram_only: boolean;
  public_key: string;
  endpoint_host: string;
  endpoint_port: number;
  /** Per-server node agent; when null the NODE_AGENT_URL node serves it. */
  agent_url: string | null;
  status: 'online' | 'degraded' | 'offline';
  signal_bars: number;
  sort_order: number;
};

export type ServerView = {
  id: string;
  city: string;
  countryCode: string;
  flag: string;
  region: string;
  loadPct: number;
  latencyMs: number;
  ramOnly: boolean;
  status: ServerRow['status'];
  bars: number;
};

/** What the browser may see. Node keys and endpoints stay on the server. */
export function toView(row: ServerRow): ServerView {
  return {
    id: row.id,
    city: row.city,
    countryCode: row.country_code,
    flag: row.flag,
    region: row.region,
    loadPct: row.load_pct,
    latencyMs: row.latency_ms,
    ramOnly: row.ram_only,
    status: row.status,
    bars: row.signal_bars,
  };
}

export async function listServerRows(): Promise<ServerRow[]> {
  return db.select<ServerRow>('servers', 'select=*&order=sort_order.asc');
}

export async function findServerRow(id: string): Promise<ServerRow> {
  const row = await db.selectOne<ServerRow>('servers', `id=eq.${db.eq(id)}&select=*`);
  if (!row) throw new ApiError('not_found', 'That server is no longer in the Vaultis catalogue.');
  return row;
}

/**
 * Whether a client device can dial this address at all. A container name like
 * `wg-node` only resolves inside this stack, and a config carrying one dies on
 * the phone with "Unable to resolve DNS hostname".
 */
export function isClientReachable(host: string | null | undefined): boolean {
  const value = (host ?? '').trim();
  if (!value) return false;
  if (/^(localhost|.*\.local)$/i.test(value)) return false;
  if (/^127\./.test(value) || value === '::1' || value === '[::1]') return false;
  if (/^169\.254\./.test(value) || /^fe80:/i.test(value)) return false;
  // A literal address is dialable as-is; a name needs a dot to be a real host.
  return value.includes(':') || value.includes('.');
}

export const NO_REACHABLE_ENDPOINT =
  "Add the node's public IP under Network Ops → Add Node, or set NODE_ENDPOINT_HOST to the address clients dial.";

/**
 * The endpoint a client config should point at.
 *
 * In a live deployment NODE_ENDPOINT_HOST/PORT name the address clients reach
 * (the node's public IP or DNS name); the catalogue's own endpoint_host is used
 * when they are unset.
 */
export function clientEndpoint(row: ServerRow): { host: string; port: number } {
  const host = process.env.NODE_ENDPOINT_HOST?.trim();
  const port = Number(process.env.NODE_ENDPOINT_PORT ?? '');
  return {
    host: host && host.length > 0 ? host : row.endpoint_host,
    port: Number.isFinite(port) && port > 0 ? port : row.endpoint_port,
  };
}

/**
 * The address a config is issued with when no node row carries one. The
 * catalogue's own endpoint_host is deliberately not used: a config must never
 * be issued pointing at an address a device cannot dial.
 */
export function configEndpoint(row: ServerRow): { host: string; port: number } {
  const envHost = process.env.NODE_ENDPOINT_HOST?.trim();
  const envPort = Number(process.env.NODE_ENDPOINT_PORT ?? '');
  if (!isClientReachable(envHost)) {
    throw new ApiError(
      'service_unavailable',
      `${row.city} has no address a device can reach. ${NO_REACHABLE_ENDPOINT}`,
    );
  }
  return {
    host: envHost!,
    port: Number.isFinite(envPort) && envPort > 0 ? envPort : row.endpoint_port,
  };
}

/** Smart Route ranking: lowest latency first, degraded nodes last. */
export const RECOMMENDATIONS: Record<string, string> = {
  Browsing: 'fra-1',
  '4K streaming': 'lon-1',
  Gaming: 'mad-1',
};
