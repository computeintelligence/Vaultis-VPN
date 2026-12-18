import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { deviceSettings, splitTunnelApps } from '../_shared/prefs.ts';

export default async function getSplitTunnel(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const [settings, apps] = await Promise.all([
    deviceSettings(profile.id),
    splitTunnelApps(profile.id),
  ]);

  return {
    mode: settings.split_tunnel_mode,
    apps: apps.map((app) => ({
      appId: app.app_id,
      label: app.label,
      color: app.color,
      glyph: app.glyph,
      throughVpn: app.through_vpn,
    })),
  };
}
