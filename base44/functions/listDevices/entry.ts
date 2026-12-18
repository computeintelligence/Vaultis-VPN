import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { listNodes, toNodeView } from '../_shared/nodes.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = {
  id: string;
  name: string;
  platform: 'phone' | 'desktop' | 'tablet' | 'router';
  public_key: string;
  assigned_ip: string;
  server_id: string | null;
  vpn_node_id: string | null;
  provision_status: 'simulated' | 'provisioned' | 'revoked';
  ai_dns_shield_enabled: boolean;
  split_tunnel_rules: string[] | null;
  last_handshake: string | null;
  created_at: string;
};

export default async function listDevices(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const [rows, servers, nodes] = await Promise.all([
    db.select<DeviceRow>(
      'devices',
      `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=*&order=created_at.asc`,
    ),
    db.select<{ id: string; city: string; flag: string }>('servers', 'select=id,city,flag'),
    listNodes(),
  ]);
  const serverById = new Map(servers.map((server) => [server.id, server]));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  return {
    devices: rows.map((row) => ({
      id: row.id,
      name: row.name,
      platform: row.platform,
      assignedIp: row.assigned_ip,
      publicKey: row.public_key,
      provisionStatus: row.provision_status,
      createdAt: row.created_at,
      aiDnsShieldEnabled: row.ai_dns_shield_enabled,
      splitTunnelRules: row.split_tunnel_rules ?? [],
      lastHandshake: row.last_handshake,
      server: row.server_id ? serverById.get(row.server_id) ?? null : null,
      node: row.vpn_node_id ? (nodeById.get(row.vpn_node_id) ? toNodeView(nodeById.get(row.vpn_node_id)!) : null) : null,
    })),
    simulated: isSimulated(),
  };
}
