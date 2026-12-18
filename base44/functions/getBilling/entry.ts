import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

type PlanRow = {
  code: string;
  name: string;
  price_cents: number;
  interval: 'month' | 'year';
  max_devices: number;
  tagline: string;
  features: string[];
};

export default async function getBilling(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);

  const [plans, subscription, devices] = await Promise.all([
    db.select<PlanRow>('plans', 'select=*&order=sort_order.asc'),
    db.selectOne<{ plan_code: string; status: string; started_at: string; renews_at: string | null }>(
      'subscriptions',
      `profile_id=eq.${db.eq(profile.id)}&select=plan_code,status,started_at,renews_at&order=started_at.desc&limit=1`,
    ),
    db.select<{ id: string }>(
      'devices',
      `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id`,
    ),
  ]);

  const currentCode = subscription?.plan_code ?? profile.plan_code;
  const current = plans.find((plan) => plan.code === currentCode) ?? plans[0] ?? null;

  return {
    currentPlan: current
      ? {
          code: current.code,
          name: current.name,
          priceCents: current.price_cents,
          interval: current.interval,
          maxDevices: current.max_devices,
        }
      : null,
    subscription: subscription
      ? {
          status: subscription.status,
          startedAt: subscription.started_at,
          renewsAt: subscription.renews_at,
          simulated: true,
        }
      : null,
    plans: plans.map((plan) => ({
      code: plan.code,
      name: plan.name,
      priceCents: plan.price_cents,
      interval: plan.interval,
      maxDevices: plan.max_devices,
      tagline: plan.tagline,
      features: plan.features,
    })),
    devicesUsed: devices.length,
    simulated: isSimulated(),
  };
}
