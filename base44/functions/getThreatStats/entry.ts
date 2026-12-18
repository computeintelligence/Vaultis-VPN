import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import * as db from '../_shared/supabase.ts';

/**
 * Anonymous aggregate counters for the Threat Shield stats row.
 * They carry a day and a category only — never a user or device.
 */
export default async function getThreatStats(ctx: Ctx) {
  requireUser(ctx.auth);
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.select<{ category: string; count: number }>(
    'threat_counters',
    `day=eq.${today}&select=category,count`,
  );

  const blockedToday = rows.reduce((sum, row) => sum + row.count, 0);
  const zeroDay = rows.find((row) => row.category === 'New domain')?.count ?? 0;

  return {
    blockedToday,
    zeroDay,
    categories: rows.sort((a, b) => b.count - a.count),
    /** No live resolver is wired yet, so the DNS check figure is a fixed placeholder. */
    dnsCheckMs: 12,
    simulated: true,
  };
}
