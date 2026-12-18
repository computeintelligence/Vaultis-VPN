import { requireAdmin } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated, runOpsAction as runSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';
import { object, oneOf } from '../_shared/validate.ts';

const ACTIONS = ['traffic_spike', 'node_failure', 'port_scan'] as const;

/** Admin-only. Runs one simulated autonomous-agent scenario and records it. */
export default async function runOpsAction(ctx: Ctx) {
  requireAdmin(ctx.auth);
  const body = object(ctx.body, ['action'], 'ops action');
  const action = oneOf(body.action, 'action', ACTIONS);

  const outcome = runSimulated(action);
  await db.insert(
    'ops_events',
    outcome.steps.map((step) => ({ kind: action, message: step.message, outcome: step.outcome })),
  );

  // Drills stay drills: these scenarios are not executed against the fleet.
  return { ...outcome, mode: 'drill', nodeMode: isSimulated() ? 'simulated' : 'live' };
}
