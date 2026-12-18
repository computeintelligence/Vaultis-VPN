import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { reissueDevice } from '../_shared/issue.ts';
import { listNodes, rankNodes } from '../_shared/nodes.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { qrDataUrl } from '../_shared/qr.ts';
import * as db from '../_shared/supabase.ts';
import { object, uuid } from '../_shared/validate.ts';

type DeviceRow = {
  id: string;
  name: string;
  assigned_ip: string;
  public_key: string;
  server_id: string | null;
  vpn_node_id: string | null;
  ai_dns_shield_enabled: boolean;
  split_tunnel_rules: string[] | null;
};

/**
 * Issues a fresh keypair for a device. The old peer key stops being valid on its
 * node before the new one is provisioned, and the response carries the new
 * configuration plus its QR code.
 */
export default async function rotateDeviceKeys(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['deviceId'], 'device rotation');
  const deviceId = uuid(body.deviceId, 'deviceId');

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `id=eq.${db.eq(deviceId)}&profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=*`,
  );
  if (!device) throw new ApiError('not_found', 'That device is not on your account any more.');

  const nodes = await listNodes();
  const current = device.vpn_node_id
    ? nodes.find((node) => node.id === device.vpn_node_id) ?? null
    : nodes.find((node) => node.server_id === device.server_id) ?? null;
  const target = current ?? rankNodes(nodes, 'General Privacy', 'Europe')[0]?.node ?? nodes[0];
  if (!target) throw new ApiError('service_unavailable', 'No node is available to issue a configuration from.');

  const oldNode = current ?? target;
  const oldServer = await db.selectOne<{ endpoint_host: string; endpoint_port: number }>(
    'servers',
    `id=eq.${db.eq(oldNode.server_id ?? '')}&select=endpoint_host,endpoint_port`,
  );

  const issued = await reissueDevice({
    device: {
      id: device.id,
      name: device.name,
      public_key: device.public_key,
      assigned_ip: device.assigned_ip,
      server_id: device.server_id,
      split_tunnel_rules: device.split_tunnel_rules,
    },
    profileId: profile.id,
    from: {
      agentUrl: oldNode.management_api_url,
      agentToken: oldNode.management_api_secret,
      serverId: oldNode.server_id ?? oldNode.id,
      endpointHost: oldServer?.endpoint_host ?? '127.0.0.1',
      endpointPort: oldServer?.endpoint_port ?? oldNode.wg_port,
    },
    node: target,
    enableAiDns: device.ai_dns_shield_enabled,
    splitRules: device.split_tunnel_rules ?? [],
  });

  return {
    device: {
      id: device.id,
      name: device.name,
      assignedIp: issued.assignedIp,
      publicKey: issued.publicKey,
      provisionStatus: issued.peer.confirmed ? 'provisioned' : 'simulated',
      server: target.server_id ? { id: target.server_id, city: target.city } : null,
    },
    config: issued.config,
    fileName: issued.fileName,
    qrDataUrl: await qrDataUrl(issued.config),
    dns: issued.dns,
    endpoint: issued.endpoint,
    shownOnce: true,
    simulated: isSimulated(),
  };
}
