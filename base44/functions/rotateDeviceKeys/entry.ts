import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { isSimulated, provisionPeer, revokePeer, type PeerState } from '../_shared/nodeAgent.ts';
import { clientEndpoint, findServerRow } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';
import { object, uuid } from '../_shared/validate.ts';
import { buildConfig, configFileName, generateKeypair, randomTunnelIp } from '../_shared/wireguard.ts';

type DeviceRow = { id: string; name: string; assigned_ip: string; public_key: string; server_id: string | null };

/** Issues a fresh keypair for a device. The old peer key stops being valid. */
export default async function rotateDeviceKeys(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['deviceId'], 'device rotation');
  const deviceId = uuid(body.deviceId, 'deviceId');

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `id=eq.${db.eq(deviceId)}&profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,name,assigned_ip,public_key,server_id`,
  );
  if (!device) throw new ApiError('not_found', 'That device is not on your account any more.');

  const server = await findServerRow(device.server_id ?? 'fra-1');
  const endpoint = clientEndpoint(server);
  const keys = generateKeypair();
  const assignedIp = randomTunnelIp();

  const [updated] = await db.update<DeviceRow>(
    'devices',
    `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`,
    {
      public_key: keys.publicKey,
      assigned_ip: assignedIp,
      provision_status: 'simulated',
    },
  );

  // The old key must stop working on the node before the new one is issued.
  await revokePeer({
    deviceId: device.id,
    publicKey: device.public_key,
    assignedIp: device.assigned_ip,
    serverId: server.id,
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    agentUrl: server.agent_url,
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
    // The node refused the new key, so the device must not keep it either.
    await db.update('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`, {
      public_key: device.public_key,
      assigned_ip: device.assigned_ip,
      provision_status: 'revoked',
    });
    throw cause;
  }

  if (peer.confirmed) {
    await db.update('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`, {
      provision_status: 'provisioned',
    });
  }

  return {
    device: {
      id: updated.id,
      name: updated.name,
      assignedIp,
      publicKey: keys.publicKey,
      provisionStatus: peer.confirmed ? 'provisioned' : 'simulated',
      server: { id: server.id, city: server.city, flag: server.flag },
    },
    config: buildConfig({
      privateKey: keys.privateKey,
      address: assignedIp,
      publicKey: peer.serverPublicKey ?? server.public_key,
      endpointHost: endpoint.host,
      endpointPort: endpoint.port,
      dns: peer.dnsAddress ? [peer.dnsAddress] : undefined,
    }),
    fileName: configFileName(updated.name),
    shownOnce: true,
    simulated: isSimulated(),
  };
}
