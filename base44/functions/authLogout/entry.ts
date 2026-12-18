import { destroySession } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';

export default async function authLogout(ctx: Ctx) {
  if (ctx.token) await destroySession(ctx.token);
  ctx.setSession(null);
  return { signedOut: true };
}
