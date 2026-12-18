import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { splitTunnelApps } from '../_shared/prefs.ts';
import * as db from '../_shared/supabase.ts';
import { bool, oneOf, object, slug } from '../_shared/validate.ts';

const MODES = ['exclude', 'include'] as const;

export default async function saveSplitTunnel(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['appId', 'throughVpn', 'mode'], 'split tunnel update');

  if (body.appId !== undefined) {
    const appId = slug(body.appId, 'appId');
    const throughVpn = bool(body.throughVpn, 'throughVpn');
    const apps = await splitTunnelApps(profile.id);
    if (!apps.some((app) => app.app_id === appId)) {
      throw new ApiError('not_found', 'That app is not in your split tunnel list.');
    }
    const [updated] = await db.update(
      'split_tunnel_apps',
      `profile_id=eq.${db.eq(profile.id)}&app_id=eq.${db.eq(appId)}`,
      { through_vpn: throughVpn },
    );
    return { app: { appId, throughVpn: (updated as { through_vpn: boolean }).through_vpn } };
  }

  if (body.mode !== undefined) {
    const mode = oneOf(body.mode, 'mode', MODES);
    const [updated] = await db.update(
      'device_settings',
      `profile_id=eq.${db.eq(profile.id)}`,
      { split_tunnel_mode: mode },
    );
    return { mode: (updated as { split_tunnel_mode: string }).split_tunnel_mode };
  }

  throw new ApiError('invalid_input', 'Send an appId with throughVpn, or a mode.');
}
