import { createSession, verifyPassword } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as limiter from '../_shared/limiter.ts';
import * as db from '../_shared/supabase.ts';
import { email, object, str } from '../_shared/validate.ts';

type UserRow = { id: string; email: string; display_name: string; password_hash: string; created_at: string };

export default async function authLogin(ctx: Ctx) {
  const body = object(ctx.body, ['email', 'password'], 'sign-in request');
  const mail = email(body.email);
  const secret = str(body.password, 'password', { max: 200 });

  const throttle = limiter.consume(`login:${mail}`, 8, 10 * 60_000);
  if (!throttle.allowed) {
    throw new ApiError(
      'rate_limited',
      `Too many sign-in attempts. Try again in ${Math.ceil(throttle.retryAfterSeconds / 60)} minutes.`,
    );
  }

  const user = await db.selectOne<UserRow>('vaultis_users', `email=eq.${db.eq(mail)}&select=*`);
  const valid = user ? await verifyPassword(secret, user.password_hash) : false;
  if (!user || !valid) {
    throw new ApiError('unauthenticated', 'That email and password do not match an account.');
  }

  limiter.reset(`login:${mail}`);
  const { token } = await createSession(user.id);
  ctx.setSession(token);

  const profile = await db.selectOne(
    'profiles',
    `base44_user_id=eq.${db.eq(user.id)}&select=id,display_name,username,role,plan_code,trial_ends_at,created_at,base44_user_id`,
  );

  return {
    user: { id: user.id, email: user.email, displayName: user.display_name },
    profile,
  };
}
