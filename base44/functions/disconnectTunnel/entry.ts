import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';

/** Ends the caller's tunnel. There is no session to delete because none is stored. */
export default async function disconnectTunnel(ctx: Ctx) {
  requireUser(ctx.auth);
  return { connected: false, protected: false, simulated: isSimulated() };
}
