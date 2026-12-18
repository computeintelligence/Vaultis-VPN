import { createSession, getProfile, hashPassword, type Profile } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as db from '../_shared/supabase.ts';
import { email, object, password, str } from '../_shared/validate.ts';

type NewUser = { id: string; email: string; display_name: string; created_at: string };

export default async function authSignup(ctx: Ctx) {
  const body = object(ctx.body, ['email', 'password', 'displayName'], 'sign-up request');
  const mail = email(body.email);
  const secret = password(body.password);
  const displayName = str(body.displayName, 'displayName', { min: 2, max: 60 });

  const existing = await db.selectOne('vaultis_users', `email=eq.${db.eq(mail)}&select=id`);
  if (existing) {
    throw new ApiError('conflict', 'An account with that email already exists. Sign in instead.');
  }

  // The first account on a fresh deployment owns the operator console.
  const earlierProfiles = await db.select('profiles', 'select=id&limit=1');

  const [user] = await db.insert<NewUser>('vaultis_users', {
    email: mail,
    password_hash: await hashPassword(secret),
    display_name: displayName,
  });

  const profile = await getProfile(user);
  const firstOperator = earlierProfiles.length === 0;
  const finalProfile = firstOperator
    ? (await db.update<Profile>('profiles', `id=eq.${db.eq(profile.id)}`, { role: 'admin' }))[0]
    : profile;

  const { token } = await createSession(user.id);
  ctx.setSession(token);

  return {
    user: { id: user.id, email: user.email, displayName: user.display_name },
    profile: finalProfile,
  };
}
