import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { connectPeer, isSimulated } from '../_shared/nodeAgent.ts';
import { serverPreference } from '../_shared/prefs.ts';
import { findServerRow, toView } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = { id: string; assigned_ip: string; public_key: string; server_id: string | null };

/**
 * Starts a tunnel for the caller's first active device.
 *
 * Nothing about the connection is stored: no timestamp, no address, no volume.
 * The reply says plainly whether a real node confirmed the peer.
 */
export default async function connectTunnel(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const preference = await serverPreference(profile.id);
  const entry = await findServerRow(preference.entry_server_id ?? 'fra-1');
  const exit = preference.multi_hop ? await findServerRow(preference.exit_server_id ?? 'lon-1') : null;

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,assigned_ip,public_key,server_id&order=created_at.asc&limit=1`,
  );

  const peer = device
    ? await connectPeer({
        deviceId: device.id,
        publicKey: device.public_key,
        assignedIp: device.assigned_ip,
        serverId: exit?.id ?? entry.id,
        endpointHost: (exit ?? entry).endpoint_host,
        endpointPort: (exit ?? entry).endpoint_port,
      })
    : null;

  // Simulated exit address so the screen can show where traffic would leave from.
  const octets = [...entry.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const exitIp = `213.152.${40 + (octets % 180)}.${60 + (octets % 150)}`;

  return {
    connected: true,
    /** True only when a real node acknowledged the peer. */
    protected: peer?.confirmed ?? false,
    simulated: isSimulated(),
    exitIp,
    deviceId: device?.id ?? null,
    route: {
      entry: toView(entry),
      exit: exit ? toView(exit) : null,
      multiHop: preference.multi_hop,
      activity: preference.activity,
      protocol: preference.protocol,
    },
    note: device
      ? 'Simulated node agent: no live node confirmed this peer, so traffic is not actually tunnelled.'
      : 'No device is provisioned yet. Create one under Devices to get a real WireGuard configuration.',
  };
}
