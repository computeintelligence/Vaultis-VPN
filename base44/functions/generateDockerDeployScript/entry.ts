import { randomBytes } from 'node:crypto';
import { requireAdmin } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { deployBundle } from '../_shared/deployScript.ts';
import { findNode, PROVIDERS, toNodeView, type VpnNodeRow } from '../_shared/nodes.ts';
import * as db from '../_shared/supabase.ts';
import { int, object, oneOf, optionalStr, str } from '../_shared/validate.ts';

/**
 * Registers a Docker node (when fields are sent) and returns the one-command
 * bootstrap for it. Admin only: the bundle contains the node's management token.
 */
export default async function generateDockerDeployScript(ctx: Ctx) {
  requireAdmin(ctx.auth);
  const body = object(
    ctx.body,
    ['nodeId', 'name', 'countryCode', 'city', 'publicIp', 'provider', 'wgPort', 'bandwidthLimitGb'],
    'node',
  );

  let node: VpnNodeRow;
  if (body.nodeId !== undefined) {
    node = await findNode(str(body.nodeId, 'nodeId', { max: 64 }));
  } else {
    const name = str(body.name, 'name', { min: 3, max: 60 });
    const countryCode = str(body.countryCode, 'countryCode', {
      min: 2,
      max: 2,
      pattern: /^[A-Za-z]{2}$/,
      patternHint: 'countryCode must be a two-letter code such as ZA or DE.',
    }).toUpperCase();
    const city = str(body.city, 'city', { min: 2, max: 60 });
    const publicIp = optionalStr(body.publicIp, 'publicIp', { max: 64 });
    const provider = oneOf(body.provider, 'provider', PROVIDERS);
    const wgPort = body.wgPort === undefined ? 51820 : int(body.wgPort, 'wgPort', { min: 1, max: 65_535 });
    const bandwidthLimitGb =
      body.bandwidthLimitGb === undefined ? 1000 : int(body.bandwidthLimitGb, 'bandwidthLimitGb', { min: 1, max: 100_000 });

    const id = `node-${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32)}-${randomBytes(3).toString('hex')}`;

    [node] = await db.insert<VpnNodeRow>('vpn_nodes', {
      id,
      name,
      country_code: countryCode,
      city,
      public_ip: publicIp ?? null,
      provider,
      wg_port: wgPort,
      bandwidth_limit_gb: bandwidthLimitGb,
      status: 'provisioning',
      management_api_secret: randomBytes(24).toString('hex'),
    });
  }

  // A node always needs its own management token before it can be managed.
  let agentToken = node.management_api_secret ?? '';
  if (!agentToken) {
    agentToken = randomBytes(24).toString('hex');
    await db.update('vpn_nodes', `id=eq.${db.eq(node.id)}`, { management_api_secret: agentToken });
  }

  const bundle = await deployBundle(node, agentToken);
  return {
    node: toNodeView(node),
    script: bundle.script,
    compose: bundle.compose,
    /** Where this node pushes its telemetry. */
    webhookUrl: `${(process.env.PUBLIC_API_URL?.trim() || 'http://localhost:8787').replace(/\/+$/, '')}/api/webhooks/node-health/${node.id}`,
  };
}
