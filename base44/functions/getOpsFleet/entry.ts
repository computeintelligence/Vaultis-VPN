import { requireAdmin } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { listNodes, toNodeView } from '../_shared/nodes.ts';
import { fleet, isSimulated } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

type ServerRow = { id: string; city: string; load_pct: number; status: string; agent_url: string | null };

/** Operator console. Admin only. */
export default async function getOpsFleet(ctx: Ctx) {
  requireAdmin(ctx.auth);

  const [servers, events, vpnNodes] = await Promise.all([
    db.select<ServerRow>('servers', 'select=id,city,load_pct,status,agent_url&order=sort_order.asc'),
    db.select<{ id: string; kind: string; message: string; outcome: string; created_at: string }>(
      'ops_events',
      'select=id,kind,message,outcome,created_at&order=created_at.desc&limit=8',
    ),
    listNodes(),
  ]);

  return {
    nodes: await fleet(servers),
    /** The Docker fleet: provider, load, bandwidth, peers and health per node. */
    vpnNodes: vpnNodes.map(toNodeView),
    events: events.map((event) => ({
      id: event.id,
      kind: event.kind,
      message: event.message,
      outcome: event.outcome,
      createdAt: event.created_at,
    })),
    simulated: isSimulated(),
  };
}
