import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = {
  id: string;
  name: string;
  platform: 'phone' | 'desktop' | 'tablet' | 'router';
  public_key: string;
  assigned_ip: string;
  server_id: string | null;
  provision_status: 'simulated' | 'provisioned' | 'revoked';
  created_at: string;
};

export default async function listDevices(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const rows = await db.select<DeviceRow>(
    'devices',
    `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=*&order=created_at.asc`,
  );

  const servers = await db.select<{ id: string; city: string; flag: string }>(
    'servers',
    'select=id,city,flag',
  );
  const serverById = new Map(servers.map((server) => [server.id, server]));

  return {
    devices: rows.map((row) => ({
      id: row.id,
      name: row.name,
      platform: row.platform,
      assignedIp: row.assigned_ip,
      publicKey: row.public_key,
      provisionStatus: row.provision_status,
      createdAt: row.created_at,
      server: row.server_id ? serverById.get(row.server_id) ?? null : null,
    })),
    simulated: isSimulated(),
  };
}
