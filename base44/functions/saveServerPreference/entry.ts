import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { serverPreference } from '../_shared/prefs.ts';
import { findServerRow } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';
import { bool, oneOf, slug } from '../_shared/validate.ts';

const ACTIVITIES = ['Browsing', '4K streaming', 'Gaming'] as const;
const PROTOCOLS = ['WireGuard', 'OpenVPN', 'Shadowsocks'] as const;

export default async function saveServerPreference(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError('invalid_input', 'Send the route as a JSON object.');
  }

  const current = await serverPreference(profile.id);
  const entryServerId = body.entryServerId === undefined ? current.entry_server_id : slug(body.entryServerId, 'entryServerId');
  const exitServerId = body.exitServerId === undefined ? current.exit_server_id : slug(body.exitServerId, 'exitServerId');
  const multiHop = body.multiHop === undefined ? current.multi_hop : bool(body.multiHop, 'multiHop');
  const activity = body.activity === undefined ? current.activity : oneOf(body.activity, 'activity', ACTIVITIES);
  const protocol = body.protocol === undefined ? current.protocol : oneOf(body.protocol, 'protocol', PROTOCOLS);

  if (entryServerId) await findServerRow(entryServerId);
  if (exitServerId) await findServerRow(exitServerId);
  if (multiHop && entryServerId && exitServerId && entryServerId === exitServerId) {
    throw new ApiError('invalid_input', 'Pick two different servers for multi-hop: the exit must differ from the entry.', 'exitServerId');
  }

  const [updated] = await db.update(
    'server_preferences',
    `profile_id=eq.${db.eq(profile.id)}`,
    {
      entry_server_id: entryServerId,
      exit_server_id: exitServerId,
      multi_hop: multiHop,
      activity,
      protocol,
      updated_at: new Date().toISOString(),
    },
  );

  // The protocol is one setting, shown on both Servers and Settings.
  await db.update('device_settings', `profile_id=eq.${db.eq(profile.id)}`, { protocol });

  return { preference: updated };
}
