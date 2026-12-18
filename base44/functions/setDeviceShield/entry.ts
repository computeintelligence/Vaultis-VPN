import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as db from '../_shared/supabase.ts';
import { bool, object, uuid } from '../_shared/validate.ts';

/**
 * Toggles the AI DNS shield for one device. The resolver is written into the
 * WireGuard configuration, so the change takes effect when that device's config
 * is next issued — the response says so instead of implying it is live.
 */
export default async function setDeviceShield(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['deviceId', 'enabled'], 'device');
  const deviceId = uuid(body.deviceId, 'deviceId');
  const enabled = bool(body.enabled, 'enabled');

  const [updated] = await db.update<{ id: string }>(
    'devices',
    `id=eq.${db.eq(deviceId)}&profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null`,
    { ai_dns_shield_enabled: enabled },
  );
  if (!updated) throw new ApiError('not_found', 'That device is not on your account any more.');

  return {
    deviceId,
    aiDnsShieldEnabled: enabled,
    note: enabled
      ? 'The AI DNS filter is set for this device. Issue its configuration again to apply the resolver.'
      : 'The AI DNS filter is off for this device. Issue its configuration again to use the public resolver.',
  };
}
