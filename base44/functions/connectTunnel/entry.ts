import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { connectPeer, isSimulated } from '../_shared/nodeAgent.ts';
import { serverPreference } from '../_shared/prefs.ts';
import { clientEndpoint, findServerRow, toView } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = { id: string; assigned_ip: string; public_key: string; server_id: string | null };

function ago(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

/**
 * Starts a tunnel for the caller's first active device.
 *
 * Nothing about the connection is stored: no timestamp, no address, no volume.
 * `protected` is true only when a real node lists the peer *and* reports a
 * handshake, so the screen can never claim a tunnel that is not carrying
 * traffic.
 */
export default async function connectTunnel(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const preference = await serverPreference(profile.id);
  const entry = await findServerRow(preference.entry_server_id ?? 'fra-1');
  const exit = preference.multi_hop ? await findServerRow(preference.exit_server_id ?? 'lon-1') : null;
  const target = exit ?? entry;
  const endpoint = clientEndpoint(target);

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,assigned_ip,public_key,server_id&order=created_at.asc&limit=1`,
  );

  const peer = device
    ? await connectPeer({
        deviceId: device.id,
        publicKey: device.public_key,
        assignedIp: device.assigned_ip,
        serverId: target.id,
        endpointHost: endpoint.host,
        endpointPort: endpoint.port,
        agentUrl: target.agent_url,
      })
    : null;

  const live = !isSimulated();
  const protectedNow = peer?.confirmed === true && peer.handshake !== null;
  const nodeName = peer?.nodeCity ?? target.city;

  // Simulated mode invents an exit address, and says so on screen. Live mode
  // only ever shows the address the node itself reported.
  const octets = [...entry.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const exitIp = peer?.exitIp ?? (live ? null : `213.152.${40 + (octets % 180)}.${60 + (octets % 150)}`);

  const note = !device
    ? 'No device is provisioned yet. Create one under Devices to get a real WireGuard configuration.'
    : live
      ? protectedNow
        ? `Tunnelling through the ${nodeName} node. The node confirmed a handshake ${ago(peer!.handshake!)}.`
        : peer?.confirmed
          ? `Peer is provisioned on the ${nodeName} node. Waiting for a handshake — import the configuration into the WireGuard app on this device.`
          : `The ${nodeName} node did not confirm this peer.`
      : 'Simulated node agent: no live node confirmed this peer, so traffic is not actually tunnelled.';

  return {
    connected: true,
    /** True only when a real node lists the peer and reports a handshake. */
    protected: protectedNow,
    simulated: !live,
    handshake: peer?.handshake ?? null,
    nodeCity: peer?.nodeCity ?? null,
    exitIp,
    deviceId: device?.id ?? null,
    route: {
      entry: toView(entry),
      exit: exit ? toView(exit) : null,
      multiHop: preference.multi_hop,
      activity: preference.activity,
      protocol: preference.protocol,
    },
    note,
  };
}
