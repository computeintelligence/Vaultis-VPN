import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { enforcePlanLimit, issueDevice, PLATFORMS } from '../_shared/issue.ts';
import { findNode, toNodeView } from '../_shared/nodes.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { qrDataUrl } from '../_shared/qr.ts';
import { array, bool, object, oneOf, optionalStr, str } from '../_shared/validate.ts';

const rule = (item: unknown, field: string) => str(item, field, { max: 253 });

/**
 * Provisions a new peer on a Docker exit node and returns the configuration the
 * user imports, plus a QR code for the mobile apps. The AI DNS filter address is
 * written into the config when the shield is on; the private key is returned once
 * and never stored.
 */
export default async function generateWireGuardConfig(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(
    ctx.body,
    ['nodeId', 'deviceName', 'enableAiDns', 'platform', 'splitTunnelRules'],
    'device',
  );
  const nodeId = str(body.nodeId, 'nodeId', { max: 64 });
  const deviceName = str(body.deviceName, 'deviceName', { min: 2, max: 40 });
  const enableAiDns = bool(body.enableAiDns, 'enableAiDns');
  const platform = body.platform === undefined ? 'phone' : oneOf(body.platform, 'platform', PLATFORMS);
  const splitTunnelRules =
    body.splitTunnelRules === undefined
      ? []
      : array(body.splitTunnelRules, 'splitTunnelRules', { max: 20, of: rule });

  const node = await findNode(nodeId);
  if (node.status === 'offline') {
    throw new ApiError('service_unavailable', 'That node is offline. Pick another one.');
  }

  await enforcePlanLimit(profile.id, profile.plan_code);

  const issued = await issueDevice({
    profileId: profile.id,
    node,
    deviceName,
    platform,
    enableAiDns,
    splitRules: splitTunnelRules,
  });

  return {
    device: {
      id: issued.deviceId,
      name: deviceName,
      platform,
      assignedIp: issued.assignedIp,
      publicKey: issued.publicKey,
      provisionStatus: issued.peer.confirmed ? 'provisioned' : 'simulated',
      aiDnsShieldEnabled: enableAiDns,
      splitTunnelRules,
      node: toNodeView(node),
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
