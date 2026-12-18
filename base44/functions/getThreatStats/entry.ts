import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { dnsShield } from '../_shared/nodeAgent.ts';
import * as db from '../_shared/supabase.ts';

/**
 * Threat Shield numbers.
 *
 * `blockedToday`/`zeroDay` are anonymous counters (day + category only) from the
 * AI domain checks. `node` is what the VPN node itself reports: its ad/tracker
 * blocklist, how many queries it really refused, and the address a connected
 * device is seen as. Nothing here identifies a person or a device.
 */
export default async function getThreatStats(ctx: Ctx) {
  requireUser(ctx.auth);
  const today = new Date().toISOString().slice(0, 10);
  const [rows, shield] = await Promise.all([
    db.select<{ category: string; count: number }>('threat_counters', `day=eq.${today}&select=category,count`),
    dnsShield(),
  ]);

  const blockedToday = rows.reduce((sum, row) => sum + row.count, 0);
  const zeroDay = rows.find((row) => row.category === 'New domain')?.count ?? 0;

  return {
    blockedToday,
    zeroDay,
    categories: rows.sort((a, b) => b.count - a.count),
    /** Measured round trip of a real DNS answer on the node; null when it did not answer. */
    dnsCheckMs: shield.latencyMs,
    node: {
      reachable: shield.reachable,
      enabled: shield.enabled,
      address: shield.address,
      city: shield.city,
      blocklist: shield.blocklist,
      blockedQueries: shield.blockedQueries,
      topBlocked: shield.topBlocked,
      /** The node's egress address: the IP a device inside its tunnel appears as. */
      egressIp: shield.egressIp,
    },
    simulated: !shield.reachable,
  };
}
