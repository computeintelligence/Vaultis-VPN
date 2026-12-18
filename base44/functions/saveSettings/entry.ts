import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { deviceSettings } from '../_shared/prefs.ts';
import * as db from '../_shared/supabase.ts';
import { bool, oneOf, object } from '../_shared/validate.ts';

const PROTOCOLS = ['WireGuard', 'OpenVPN', 'Shadowsocks'] as const;
const MODES = ['exclude', 'include'] as const;

export default async function saveSettings(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(
    ctx.body,
    ['protocol', 'killSwitch', 'threatShield', 'obfuscation', 'splitTunnelMode'],
    'settings update',
  );

  const patch: Record<string, unknown> = {};
  if (body.protocol !== undefined) patch.protocol = oneOf(body.protocol, 'protocol', PROTOCOLS);
  if (body.killSwitch !== undefined) patch.kill_switch = bool(body.killSwitch, 'killSwitch');
  if (body.threatShield !== undefined) patch.threat_shield = bool(body.threatShield, 'threatShield');
  if (body.obfuscation !== undefined) patch.obfuscation = bool(body.obfuscation, 'obfuscation');
  if (body.splitTunnelMode !== undefined) {
    patch.split_tunnel_mode = oneOf(body.splitTunnelMode, 'splitTunnelMode', MODES);
  }

  if (Object.keys(patch).length === 0) {
    throw new ApiError('invalid_input', 'Change at least one setting before saving.');
  }

  await deviceSettings(profile.id);
  patch.updated_at = new Date().toISOString();

  const [updated] = await db.update('device_settings', `profile_id=eq.${db.eq(profile.id)}`, patch);
  if (patch.protocol) {
    await db.update('server_preferences', `profile_id=eq.${db.eq(profile.id)}`, { protocol: patch.protocol });
  }

  return {
    protocol: (updated as Record<string, unknown>).protocol,
    killSwitch: (updated as Record<string, unknown>).kill_switch,
    threatShield: (updated as Record<string, unknown>).threat_shield,
    obfuscation: (updated as Record<string, unknown>).obfuscation,
    splitTunnelMode: (updated as Record<string, unknown>).split_tunnel_mode,
  };
}
