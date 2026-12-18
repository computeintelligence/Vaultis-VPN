import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

/**
 * Profile screen data. Deliberately no connection state: Vaultis does not store
 * when a device connected, so the screen reports provisioned devices instead.
 */
export default async function getProfile(ctx: Ctx) {
  const { user, profile } = requireUser(ctx.auth);

  const [devices, subscription] = await Promise.all([
    db.select<{ id: string; provision_status: string }>(
      'devices',
      `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,provision_status`,
    ),
    db.selectOne<{ plan_code: string; status: string; renews_at: string | null }>(
      'subscriptions',
      `profile_id=eq.${db.eq(profile.id)}&select=plan_code,status,renews_at&order=started_at.desc&limit=1`,
    ),
  ]);

  const createdAt = new Date(profile.created_at);
  const days = Math.max(1, Math.floor((Date.now() - createdAt.getTime()) / 86_400_000) + 1);

  return {
    displayName: profile.display_name,
    email: user.email,
    username: profile.username,
    role: profile.role,
    accountType: subscription?.plan_code ?? profile.plan_code,
    subscriptionStatus: subscription?.status ?? 'trial',
    firstLogin: profile.created_at,
    expiresAt: subscription?.renews_at ?? profile.trial_ends_at,
    memberDays: days,
    devices: {
      total: devices.length,
      provisioned: devices.filter((device) => device.provision_status === 'provisioned').length,
      simulated: devices.every((device) => device.provision_status !== 'provisioned'),
    },
    simulated: isSimulated(),
  };
}
