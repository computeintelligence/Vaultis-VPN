import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { listNodes, rankNodes, toNodeView, USE_CASES } from '../_shared/nodes.ts';
import { object, oneOf, optionalStr } from '../_shared/validate.ts';

/**
 * Picks the best exit node for a use case from the metrics the fleet reported:
 * AI health score, CPU load, remaining bandwidth and measured latency. The
 * explanation names the numbers that decided it, so nothing is a black box.
 */
export default async function aiSmartRouteRecommend(ctx: Ctx) {
  requireUser(ctx.auth);
  const body = object(ctx.body, ['useCase', 'userRegion'], 'recommendation');
  const useCase = oneOf(body.useCase, 'useCase', USE_CASES);
  const region = optionalStr(body.userRegion, 'userRegion', { max: 40 }) ?? 'Europe';

  const ranked = rankNodes(await listNodes(), useCase, region);
  if (ranked.length === 0) {
    throw new ApiError('service_unavailable', 'No online node can serve that request right now.');
  }

  const [best, ...rest] = ranked;
  return {
    useCase,
    region,
    recommendation: {
      node: toNodeView(best.node),
      score: best.score,
      reasons: best.reasons,
    },
    alternatives: rest.slice(0, 3).map((entry) => ({
      node: toNodeView(entry.node),
      score: entry.score,
    })),
    explanation: `${best.node.city} scores ${best.score}/100 for ${useCase.toLowerCase()}: ${best.reasons.join(', ')}.`,
    useCases: USE_CASES,
  };
}
