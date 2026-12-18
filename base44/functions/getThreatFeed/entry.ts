import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import * as db from '../_shared/supabase.ts';

type LogRow = {
  id: string;
  domain: string;
  threat_category: 'phishing' | 'malware' | 'tracker' | 'zero_day_anomaly';
  ai_confidence_score: number;
  blocked_at: string;
  node_id: string | null;
};

/**
 * The caller's own AI DNS verdicts for the last seven days. Only rows belonging
 * to this account are returned: a node-level batch carries no identity and is
 * never shown to a user.
 */
export default async function getThreatFeed(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const [rows, nodes] = await Promise.all([
    db.select<LogRow>(
      'threat_logs',
      `profile_id=eq.${db.eq(profile.id)}&blocked_at=gte.${encodeURIComponent(since)}&select=id,domain,threat_category,ai_confidence_score,blocked_at,node_id&order=blocked_at.desc&limit=200`,
    ),
    db.select<{ id: string; city: string }>('vpn_nodes', 'select=id,city'),
  ]);
  const cityById = new Map(nodes.map((node) => [node.id, node.city]));

  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.threat_category, (counts.get(row.threat_category) ?? 0) + 1);

  return {
    days: 7,
    total: rows.length,
    byCategory: [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    entries: rows.map((row) => ({
      id: row.id,
      domain: row.domain,
      category: row.threat_category,
      confidence: Number(row.ai_confidence_score),
      blockedAt: row.blocked_at,
      nodeCity: row.node_id ? cityById.get(row.node_id) ?? null : null,
    })),
  };
}
