import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { endpointFor } from '../_shared/issue.ts';
import { isSimulated, provisionPeer, type PeerState } from '../_shared/nodeAgent.ts';
import type { VpnNodeRow } from '../_shared/nodes.ts';
import { configEndpoint, findServerRow } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';
import { object, oneOf, optionalStr, str } from '../_shared/validate.ts';
import { buildConfig, configFileName, generateKeypair, randomTunnelIp } from '../_shared/wireguard.ts';

const PLATFORMS = ['phone', 'desktop', 'tablet', 'router'] as const;

async function uniqueIp(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = randomTunnelIp();
    const clash = await db.selectOne('devices', `assigned_ip=eq.${db.eq(candidate)}&select=id`);
    if (!clash) return candidate;
  }
  throw new ApiError('conflict', 'Could not allocate a tunnel address. Try again.');
}

export default async function createDevice(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['name', 'platform', 'serverId'], 'device');
  const name = str(body.name, 'name', { min: 2, max: 40 });
  const platform = oneOf(body.platform, 'platform', PLATFORMS);
  const serverId = optionalStr(body.serverId, 'serverId', { max: 64 });

  const plan = await db.selectOne<{ max_devices: number; name: string }>(
    'plans',
    `code=eq.${db.eq(profile.plan_code)}&select=max_devices,name`,
  );
  const active = await db.select<{ id: string }>(
    'devices',
    `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id`,
  );
  const limit = plan?.max_devices ?? 1;
  if (active.length >= limit) {
    throw new ApiError(
      'conflict',
      `Your ${plan?.name ?? 'current'} plan allows ${limit} device${limit === 1 ? '' : 's'}. Revoke one, or upgrade under Billing.`,
    );
  }

  const server = await findServerRow(serverId ?? 'fra-1');
  const node = await db.selectOne<VpnNodeRow>(
    'vpn_nodes',
    `server_id=eq.${db.eq(server.id)}&select=*`,
  );

  // Resolved before the device exists: a node no device can reach must not
  // leave a half-issued device or a peer behind.
  const endpoint = node ? endpointFor(node) : configEndpoint(server);
  const keys = generateKeypair();
  const assignedIp = await uniqueIp();

  const [device] = await db.insert<{ id: string; created_at: string }>('devices', {
    profile_id: profile.id,
    name,
    platform,
    public_key: keys.publicKey,
    assigned_ip: assignedIp,
    server_id: server.id,
    vpn_node_id: node?.id ?? null,
    wg_client_id: keys.publicKey,
    provision_status: 'simulated',
  });

  let peer: PeerState;
  try {
    peer = await provisionPeer({
      deviceId: device.id,
      publicKey: keys.publicKey,
      assignedIp,
      serverId: server.id,
      endpointHost: endpoint.host,
      endpointPort: endpoint.port,
      agentUrl: server.agent_url,
    });
  } catch (cause) {
    // The node refused the peer, so the device must not stay on the account.
    await db.remove('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`);
    throw cause;
  }

  if (peer.confirmed) {
    await db.update('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`, {
      provision_status: 'provisioned',
    });
  }

  // In live mode the node's own key is authoritative: the seeded catalogue key
  // would produce a config no node answers.
  if (peer.serverPublicKey && peer.serverPublicKey !== server.public_key) {
    await db.update('servers', `id=eq.${db.eq(server.id)}`, { public_key: peer.serverPublicKey });
  }

  const config = buildConfig({
    privateKey: keys.privateKey,
    address: assignedIp,
    publicKey: peer.serverPublicKey ?? server.public_key,
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    // The node's own resolver, so the device's DNS (and ad blocking) stays
    // inside the tunnel. Without a node there is nothing to point at.
    dns: peer.dnsAddress ? [peer.dnsAddress] : undefined,
  });

  return {
    device: {
      id: device.id,
      name,
      platform,
      assignedIp,
      publicKey: keys.publicKey,
      provisionStatus: peer.confirmed ? 'provisioned' : 'simulated',
      server: { id: server.id, city: server.city, flag: server.flag },
      createdAt: device.created_at,
    },
    config,
    fileName: configFileName(name),
    endpoint,
    /** The private key is returned once and never stored. */
    shownOnce: true,
    simulated: isSimulated(),
  };
}
