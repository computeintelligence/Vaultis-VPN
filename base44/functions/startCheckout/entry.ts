import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as db from '../_shared/supabase.ts';
import { object, slug } from '../_shared/validate.ts';

/**
 * Starts a plan. No payment provider is connected yet, so the subscription is
 * recorded as simulated and the reply says so plainly.
 */
export default async function startCheckout(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['planCode'], 'checkout');
  const planCode = slug(body.planCode, 'planCode');

  const plan = await db.selectOne<{ code: string; name: string; price_cents: number; interval: string }>(
    'plans',
    `code=eq.${db.eq(planCode)}&select=code,name,price_cents,interval`,
  );
  if (!plan) throw new ApiError('not_found', 'That plan is not available any more.');
  if (plan.code === 'trial') {
    throw new ApiError('invalid_input', 'The trial plan cannot be purchased. Pick a paid plan.');
  }

  const renewsAt = new Date(
    Date.now() + (plan.interval === 'year' ? 365 : 30) * 86_400_000,
  ).toISOString();

  await db.update('subscriptions', `profile_id=eq.${db.eq(profile.id)}&status=eq.active`, { status: 'canceled' });
  const [subscription] = await db.insert('subscriptions', {
    profile_id: profile.id,
    plan_code: plan.code,
    status: 'simulated',
    renews_at: renewsAt,
    simulated: true,
  });
  await db.update('profiles', `id=eq.${db.eq(profile.id)}`, { plan_code: plan.code });

  return {
    subscription,
    simulated: true,
    message: `Your ${plan.name} plan is active in simulated mode. No payment was taken — connect a payment provider to charge accounts.`,
  };
}
