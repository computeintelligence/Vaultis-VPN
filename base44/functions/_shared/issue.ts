/**
 * Issuing a client device: keys, peer provisioning on a node, and the WireGuard
 * configuration handed to the user. Shared by createDevice, rotateDeviceKeys,
 * generateWireGuardConfig and the natural-language configurator so every path
 * stores the same shape and never keeps a private key.
 */
import { ApiError } from './errors.ts';
import { agentFor, type VpnNodeRow } from './nodes.ts';
import { provisionPeer, revokePeer, type PeerState } from './nodeAgent.ts';
import { isClientReachable, NO_REACHABLE_ENDPOINT } from './servers.ts';
import * as db from './supabase.ts';
import { buildConfig, configFileName, generateKeypair, randomTunnelIp } from './wireguard.ts';

export type Platform = 'phone' | 'desktop' | 'tablet' | 'router';
export const PLATFORMS: Platform[] = ['phone', 'desktop', 'tablet', 'router'];

/** Where a node's CoreDNS + AI filter answers inside its tunnel. */
export const AI_FILTER_DNS = '10.8.0.2';
/** The resolver used when the AI shield is off. */
export const PUBLIC_DNS = '1.1.1.1';

const ALLOWED_IP_CAP = 48;

async function uniqueIp(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = randomTunnelIp();
    const clash = await db.selectOne('devices', `assigned_ip=eq.${db.eq(candidate)}&select=id`);
    if (!clash) return candidate;
  }
  throw new ApiError('conflict', 'Could not allocate a tunnel address. Try again.');
}

export async function enforcePlanLimit(profileId: string, planCode: string): Promise<void> {
  const plan = await db.selectOne<{ max_devices: number; name: string }>(
    'plans',
    `code=eq.${db.eq(planCode)}&select=max_devices,name`,
  );
  const active = await db.select<{ id: string }>(
    'devices',
    `profile_id=eq.${db.eq(profileId)}&revoked_at=is.null&select=id`,
  );
  const limit = plan?.max_devices ?? 1;
  if (active.length >= limit) {
    throw new ApiError(
      'conflict',
      `Your ${plan?.name ?? 'current'} plan allows ${limit} device${limit === 1 ? '' : 's'}. Revoke one, or upgrade under Billing.`,
    );
  }
}

function toNumber(ip: string): number {
  const parts = ip.split('.').map(Number);
  return parts[0] * 16_777_216 + parts[1] * 65_536 + parts[2] * 256 + parts[3];
}

function toIp(value: number): string {
  return [Math.floor(value / 16_777_216), Math.floor(value / 65_536) % 256, Math.floor(value / 256) % 256, value % 256].join('.');
}

function parseCidr(value: string): [number, number] | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const octets = match[1].split('.').map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  const prefix = match[2] === undefined ? 32 : Number(match[2]);
  if (prefix > 32) return null;
  const size = 2 ** (32 - prefix);
  const start = Math.floor(toNumber(octets.join('.')) / size) * size;
  return [start, start + size - 1];
}

/** The smallest set of CIDRs that covers [start, end]. */
function rangeToCidrs(start: number, end: number): string[] {
  const out: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    // Largest block that starts at cursor. Unsigned math: addresses above 2^31
    // turn negative under JS bitwise operators, which once looped forever.
    // `&` returns a signed int32, so the result is read back as unsigned.
    const aligned =
      cursor === 0 ? 4_294_967_296 : ((cursor >>> 0) & ((4_294_967_296 - cursor) >>> 0)) >>> 0;
    let size = Math.max(1, Math.floor(aligned || 1));
    while (size > 1 && cursor + size - 1 > end) size /= 2;
    out.push(`${toIp(cursor)}/${32 - Math.log2(size)}`);
    const next = cursor + size;
    // A block that does not advance would spin forever; stop instead.
    if (!(next > cursor) || out.length > 64) break;
    cursor = next;
  }
  return out;
}

/**
 * Real split tunnelling: IPv4 ranges the user excluded are subtracted from
 * 0.0.0.0/0, so those destinations never enter the tunnel. Domain rules cannot
 * be expressed in AllowedIPs; they are stored on the device and enforced by the
 * node's AI DNS filter.
 */
export function allowedIpsFor(rules: string[]): string[] {
  const ranges = rules
    .map(parseCidr)
    .filter((range): range is [number, number] => range !== null)
    .sort((a, b) => a[0] - b[0]);
  if (ranges.length === 0) return ['0.0.0.0/0', '::/0'];

  const keep: [number, number][] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) keep.push([cursor, start - 1]);
    cursor = Math.max(cursor, end + 1);
    if (cursor > 4_294_967_295) break;
  }
  if (cursor <= 4_294_967_295) keep.push([cursor, 4_294_967_295]);

  const cidrs = keep.flatMap(([start, end]) => rangeToCidrs(start, end));
  return cidrs.length === 0 || cidrs.length > ALLOWED_IP_CAP ? ['0.0.0.0/0', '::/0'] : [...cidrs, '::/0'];
}

/**
 * The address a client dials: the node's own public address, or the address the
 * deployment publishes. A container name like `wg-node` only resolves inside
 * this stack, so it is never put in a config: a phone would fail on it with
 * "Unable to resolve DNS hostname".
 */
export function endpointFor(node: VpnNodeRow): { host: string; port: number } {
  const envHost = process.env.NODE_ENDPOINT_HOST?.trim();
  const envPort = Number(process.env.NODE_ENDPOINT_PORT ?? '');
  if (isClientReachable(node.public_ip)) return { host: node.public_ip!.trim(), port: node.wg_port };
  if (isClientReachable(envHost)) {
    return { host: envHost!, port: Number.isFinite(envPort) && envPort > 0 ? envPort : node.wg_port };
  }
  throw new ApiError(
    'service_unavailable',
    `${node.name} has no public address, so a phone or laptop cannot reach the tunnel. ${NO_REACHABLE_ENDPOINT}`,
  );
}

/** The node's real key; the catalogue's key is only a stand-in when it has none. */
async function serverKeyFor(node: VpnNodeRow, peer: PeerState): Promise<string> {
  if (peer.serverPublicKey) return peer.serverPublicKey;
  if (node.server_id) {
    const row = await db.selectOne<{ public_key: string }>(
      'servers',
      `id=eq.${db.eq(node.server_id)}&select=public_key`,
    );
    if (row?.public_key) return row.public_key;
  }
  throw new ApiError('service_unavailable', 'The node did not report its public key, so no config can be issued.');
}

export function dnsFor(enableAiDns: boolean, peer: PeerState | null): string[] {
  if (!enableAiDns) return [PUBLIC_DNS];
  // The node's own resolver is authoritative when it has one; the CoreDNS
  // filter address is the contract for nodes that run the filter image.
  return [peer?.dnsAddress ?? AI_FILTER_DNS];
}

export type IssuedDevice = {
  deviceId: string;
  assignedIp: string;
  publicKey: string;
  config: string;
  fileName: string;
  peer: PeerState;
  dns: string[];
  /** The address the device dials; the config is built around it. */
  endpoint: { host: string; port: number };
};

export async function issueDevice(input: {
  profileId: string;
  node: VpnNodeRow;
  deviceName: string;
  platform: Platform;
  enableAiDns: boolean;
  splitRules?: string[];
}): Promise<IssuedDevice> {
  // Resolved before anything is written: a node a device cannot reach must not
  // leave a half-issued device or a peer behind.
  const endpoint = endpointFor(input.node);
  const keys = generateKeypair();
  const assignedIp = await uniqueIp();
  const splitRules = input.splitRules ?? [];
  const agent = agentFor(input.node);

  const [device] = await db.insert<{ id: string }>('devices', {
    profile_id: input.profileId,
    name: input.deviceName,
    platform: input.platform,
    public_key: keys.publicKey,
    assigned_ip: assignedIp,
    server_id: input.node.server_id,
    vpn_node_id: input.node.id,
    wg_client_id: keys.publicKey,
    ai_dns_shield_enabled: input.enableAiDns,
    split_tunnel_rules: splitRules,
    provision_status: 'simulated',
  });

  let peer: PeerState;
  try {
    peer = await provisionPeer({
      deviceId: device.id,
      publicKey: keys.publicKey,
      assignedIp,
      serverId: input.node.server_id ?? input.node.id,
      endpointHost: input.node.public_ip ?? '127.0.0.1',
      endpointPort: input.node.wg_port,
      agentUrl: agent.agentUrl,
      agentToken: agent.agentToken,
    });
  } catch (cause) {
    await db.remove('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(input.profileId)}`);
    throw cause;
  }

  await db.update('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(input.profileId)}`, {
    provision_status: peer.confirmed ? 'provisioned' : 'simulated',
  });

  const dns = dnsFor(input.enableAiDns, peer);
  const config = buildConfig({
    privateKey: keys.privateKey,
    address: assignedIp,
    publicKey: await serverKeyFor(input.node, peer),
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    dns,
    allowedIps: allowedIpsFor(splitRules),
  });

  return {
    deviceId: device.id,
    assignedIp,
    publicKey: keys.publicKey,
    config,
    fileName: configFileName(input.deviceName),
    peer,
    dns,
    endpoint,
  };
}

/**
 * Issues a fresh configuration for an existing device: the old peer is removed
 * from the node it lived on, then a new keypair is provisioned (possibly on a
 * different node) and the row is updated in place.
 */
export async function reissueDevice(input: {
  device: {
    id: string;
    name: string;
    public_key: string;
    assigned_ip: string;
    server_id: string | null;
    split_tunnel_rules?: string[] | null;
  };
  profileId: string;
  from: { agentUrl: string | null; agentToken: string | null; serverId: string; endpointHost: string; endpointPort: number };
  node: VpnNodeRow;
  enableAiDns: boolean;
  splitRules?: string[];
}): Promise<IssuedDevice> {
  // Resolved before the old key is touched: a node a device cannot reach must
  // not leave the device with no working key at all.
  const endpoint = endpointFor(input.node);
  // Fails closed: if the old key cannot be removed, no new one is issued, so a
  // device can never end up with two working keys.
  await revokePeer({
    deviceId: input.device.id,
    publicKey: input.device.public_key,
    assignedIp: input.device.assigned_ip,
    serverId: input.from.serverId,
    endpointHost: input.from.endpointHost,
    endpointPort: input.from.endpointPort,
    agentUrl: input.from.agentUrl,
    agentToken: input.from.agentToken,
  });

  const keys = generateKeypair();
  const assignedIp = await uniqueIp();
  const splitRules = input.splitRules ?? input.device.split_tunnel_rules ?? [];
  const agent = agentFor(input.node);

  const peer = await provisionPeer({
    deviceId: input.device.id,
    publicKey: keys.publicKey,
    assignedIp,
    serverId: input.node.server_id ?? input.node.id,
    endpointHost: input.node.public_ip ?? '127.0.0.1',
    endpointPort: input.node.wg_port,
    agentUrl: agent.agentUrl,
    agentToken: agent.agentToken,
  });

  await db.update('devices', `id=eq.${db.eq(input.device.id)}&profile_id=eq.${db.eq(input.profileId)}`, {
    public_key: keys.publicKey,
    assigned_ip: assignedIp,
    wg_client_id: keys.publicKey,
    server_id: input.node.server_id,
    vpn_node_id: input.node.id,
    ai_dns_shield_enabled: input.enableAiDns,
    split_tunnel_rules: splitRules,
    provision_status: peer.confirmed ? 'provisioned' : 'simulated',
    revoked_at: null,
  });

  const dns = dnsFor(input.enableAiDns, peer);
  const config = buildConfig({
    privateKey: keys.privateKey,
    address: assignedIp,
    publicKey: await serverKeyFor(input.node, peer),
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    dns,
    allowedIps: allowedIpsFor(splitRules),
  });

  return {
    deviceId: input.device.id,
    assignedIp,
    publicKey: keys.publicKey,
    config,
    fileName: configFileName(input.device.name),
    peer,
    dns,
    endpoint,
  };
}
