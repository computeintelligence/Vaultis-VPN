import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated, readPeer } from '../_shared/nodeAgent.ts';
import { clientEndpoint, findServerRow } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = {
  id: string;
  name: string;
  platform: 'phone' | 'desktop' | 'tablet' | 'router';
  public_key: string;
  assigned_ip: string;
  server_id: string | null;
};

/**
 * What the node itself reports about each of the caller's devices.
 *
 * Read-only: nothing is provisioned here, so `connected` is true only when the
 * node lists the peer *and* reports a handshake with it. A peer that exists but
 * has never handshaked is not protection, and is reported as not connected.
 */
export default async function getTunnelStatus(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const devices = await db.select<DeviceRow>(
    'devices',
    `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,name,platform,public_key,assigned_ip,server_id&order=created_at.asc`,
  );

  const rows = await Promise.all(
    devices.map(async (device) => {
      const server = await findServerRow(device.server_id ?? 'fra-1').catch(() => null);
      const idle = {
        id: device.id,
        name: device.name,
        platform: device.platform,
        connected: false,
        handshakeSec: null as number | null,
        nodeCity: server?.city ?? null,
        exitIp: null as string | null,
      };
      if (!server) return idle;

      const endpoint = clientEndpoint(server);
      const peer = await readPeer({
        deviceId: device.id,
        publicKey: device.public_key,
        assignedIp: device.assigned_ip,
        serverId: server.id,
        endpointHost: endpoint.host,
        endpointPort: endpoint.port,
        agentUrl: server.agent_url,
      }).catch(() => null);

      const handshakeSec = peer?.handshake
        ? Math.max(0, Math.round((Date.now() - new Date(peer.handshake).getTime()) / 1000))
        : null;

      // A handshake older than a few minutes is a peer that stopped talking:
      // WireGuard re-handshakes every ~2 min while traffic flows.
      const fresh = handshakeSec !== null && handshakeSec < 180;

      return {
        ...idle,
        connected: Boolean(peer?.confirmed && fresh),
        handshakeSec,
        nodeCity: peer?.nodeCity ?? server.city,
        exitIp: peer?.exitIp ?? null,
      };
    }),
  );

  return { devices: rows, simulated: isSimulated() };
}
