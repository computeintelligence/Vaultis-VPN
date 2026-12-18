import { createHash, timingSafeEqual } from 'node:crypto';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { healthScoreFor, statusFor } from '../_shared/nodes.ts';
import * as db from '../_shared/supabase.ts';
import { array, domain, object, str } from '../_shared/validate.ts';

const CATEGORIES = ['phishing', 'malware', 'tracker', 'zero_day_anomaly'] as const;
type Category = (typeof CATEGORIES)[number];

type NodeRow = {
  id: string;
  server_id: string | null;
  webhook_key: string;
  bandwidth_limit_gb: number;
};

function num(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ApiError('invalid_input', `${field} must be a number between ${min} and ${max}.`, field);
  }
  return value;
}

function sameKey(given: string, expected: string): boolean {
  const left = createHash('sha256').update(given).digest();
  const right = createHash('sha256').update(expected).digest();
  return timingSafeEqual(left, right);
}

function category(value: unknown, field: string): Category {
  if (typeof value !== 'string' || !CATEGORIES.includes(value as Category)) {
    throw new ApiError('invalid_input', `${field} must be one of: ${CATEGORIES.join(', ')}.`, field);
  }
  return value as Category;
}

/**
 * Public telemetry endpoint for the container on each node. It is secured by the
 * node's own push key, not a session: the caller is a server, not a person.
 * Metrics move the node's health score, and a CPU or bandwidth breach marks it
 * degraded before any screen can call it healthy.
 */
export default async function nodeHealthWebhook(ctx: Ctx) {
  const body = object(
    ctx.body,
    ['nodeId', 'apiKey', 'cpuLoadPercent', 'bandwidthUsedGb', 'activePeersCount', 'latencyMs', 'threats'],
    'telemetry',
  );
  const nodeId = str(body.nodeId, 'nodeId', { max: 64 });
  const apiKey = str(body.apiKey, 'apiKey', { min: 16, max: 128 });

  const node = await db.selectOne<NodeRow>(
    'vpn_nodes',
    `id=eq.${db.eq(nodeId)}&select=id,server_id,webhook_key,bandwidth_limit_gb`,
  );
  if (!node || !sameKey(apiKey, node.webhook_key)) {
    throw new ApiError('forbidden', 'Invalid node key.');
  }

  const cpu = num(body.cpuLoadPercent, 'cpuLoadPercent', 0, 100);
  const bandwidthUsedGb = num(body.bandwidthUsedGb, 'bandwidthUsedGb', 0, 1_000_000);
  const activePeers = num(body.activePeersCount, 'activePeersCount', 0, 100_000);
  const latencyMs = num(body.latencyMs, 'latencyMs', 0, 60_000);
  const limit = Number(node.bandwidth_limit_gb) || 1;

  const status = statusFor({ cpu_load_percent: cpu, bandwidth_used_gb: bandwidthUsedGb, bandwidth_limit_gb: limit });
  const health = healthScoreFor({
    cpu_load_percent: cpu,
    bandwidth_used_gb: bandwidthUsedGb,
    bandwidth_limit_gb: limit,
    latency_ms: latencyMs,
  });

  await db.update('vpn_nodes', `id=eq.${db.eq(node.id)}`, {
    cpu_load_percent: cpu,
    bandwidth_used_gb: bandwidthUsedGb,
    active_peers_count: Math.round(activePeers),
    latency_ms: Math.round(latencyMs),
    ai_health_score: health,
    status,
    updated_at: new Date().toISOString(),
  });

  // Keep the public catalogue row in step with the node that backs it.
  if (node.server_id) {
    await db.update('servers', `id=eq.${db.eq(node.server_id)}`, {
      load_pct: Math.round(cpu),
      latency_ms: Math.round(latencyMs),
      status,
    });
  }

  let logged = 0;
  if (body.threats !== undefined) {
    const threats = array(body.threats, 'threats', {
      max: 200,
      of: (item, field) => {
        const entry = object(item, ['domain', 'category', 'confidence'], field);
        return {
          domain: domain(entry.domain),
          threat_category: category(entry.category, `${field}.category`),
          ai_confidence_score: num(entry.confidence, `${field}.confidence`, 0, 1),
        };
      },
    });
    if (threats.length > 0) {
      await db.insert(
        'threat_logs',
        threats.map((threat) => ({ ...threat, node_id: node.id })),
      );
      logged = threats.length;
    }
  }

  return { accepted: true, nodeId: node.id, status, aiHealthScore: health, threatsLogged: logged };
}
