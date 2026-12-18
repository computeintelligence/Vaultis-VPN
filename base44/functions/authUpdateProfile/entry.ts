import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import * as db from '../_shared/supabase.ts';
import { object, str } from '../_shared/validate.ts';

export default async function authUpdateProfile(ctx: Ctx) {
  const { user, profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['displayName'], 'profile update');
  const displayName = str(body.displayName, 'displayName', { min: 2, max: 60 });

  const [updated] = await db.update(
    'profiles',
    `id=eq.${db.eq(profile.id)}`,
    { display_name: displayName },
  );
  await db.update('vaultis_users', `id=eq.${db.eq(user.id)}`, { display_name: displayName });

  return { profile: updated };
}
