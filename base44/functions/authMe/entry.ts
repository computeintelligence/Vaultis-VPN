import type { Ctx } from '../_shared/context.ts';

export default async function authMe(ctx: Ctx) {
  if (!ctx.auth) {
    return { authenticated: false, user: null, profile: null };
  }
  return {
    authenticated: true,
    user: {
      id: ctx.auth.user.id,
      email: ctx.auth.user.email,
      displayName: ctx.auth.user.display_name,
    },
    profile: ctx.auth.profile,
  };
}
