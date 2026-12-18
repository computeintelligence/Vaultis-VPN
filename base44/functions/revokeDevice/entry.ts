import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { revokePeer } from '../_shared/nodeAgent.ts';
import { clientEndpoint, findServerRow } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';
import { object, uuid } from '../_shared/validate.ts';

type DeviceRow = { id: string; name: string; assigned_ip: string; public_key: string; server_id: string | null };

export default async function revokeDevice(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['deviceId'], 'device revocation');
  const deviceId = uuid(body.deviceId, 'deviceId');

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `id=eq.${db.eq(deviceId)}&profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,name,assigned_ip,public_key,server_id`,
  );
  if (!device) throw new ApiError('not_found', 'That device is not on your account any more.');

  const server = await findServerRow(device.server_id ?? 'fra-1');
  const endpoint = clientEndpoint(server);
  // The node drops the key first: a device must never look revoked while its
  // key still works on the interface.
  const peer = await revokePeer({
    deviceId: device.id,
    publicKey: device.public_key,
    assignedIp: device.assigned_ip,
    serverId: server.id,
    endpointHost: endpoint.host,
    endpointPort: endpoint.port,
    agentUrl: server.agent_url,
  });
  if (!peer.simulated && peer.confirmed) {
    throw new ApiError('upstream_error', 'The VPN node still lists this key. Try revoking again.');
  }

  await db.update('devices', `id=eq.${db.eq(device.id)}&profile_id=eq.${db.eq(profile.id)}`, {
    provision_status: 'revoked',
    revoked_at: new Date().toISOString(),
  });

  return { revoked: true, deviceId: device.id };
}
