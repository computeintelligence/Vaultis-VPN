import { requireUser } from '../_shared/auth.ts';
import { CfAiError, classifierModel, parseJsonObject, runChat } from '../_shared/cfAi.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as limiter from '../_shared/limiter.ts';
import * as db from '../_shared/supabase.ts';
import { domain as domainField, object } from '../_shared/validate.ts';

const CATEGORIES = ['Phishing', 'Malware C2', 'Tracker', 'New domain', 'Clean'] as const;
type Category = (typeof CATEGORIES)[number];

/** How a verdict is recorded in threat_logs. */
const LOG_CATEGORY: Record<Exclude<Category, 'Clean'>, string> = {
  Phishing: 'phishing',
  'Malware C2': 'malware',
  Tracker: 'tracker',
  'New domain': 'zero_day_anomaly',
};

const SYSTEM = [
  'You are a DNS threat classifier for a VPN resolver.',
  'Classify the domain into exactly one category: Phishing, Malware C2, Tracker, New domain, or Clean.',
  'Reply with JSON only, no prose and no code fences:',
  '{"category":"<one of the five>","confidence":<0-1>,"reason":"<at most 90 characters, plain English>"}',
].join(' ');

/**
 * Classifies one domain with Cloudflare Workers AI.
 *
 * The domain itself is the only thing sent, and the request body is never logged.
 * Only an anonymous counter (day + category + count) is stored, never who asked.
 */
export default async function classifyDomain(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['domain'], 'domain check');
  const target = domainField(body.domain);

  const throttle = limiter.consume(`classify:${profile.id}`, 20, 60_000);
  if (!throttle.allowed) {
    throw new ApiError('rate_limited', 'That is a lot of checks at once. Wait a minute and try again.');
  }

  let answer: string;
  try {
    answer = await runChat(
      classifierModel(),
      [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Domain: ${target}` },
      ],
      { maxTokens: 160, temperature: 0 },
    );
  } catch (error) {
    if (error instanceof CfAiError) throw new ApiError('upstream_error', error.message);
    throw error;
  }

  const parsed = parseJsonObject(answer) ?? {};
  const rawCategory = typeof parsed.category === 'string' ? parsed.category.trim() : '';
  const category: Category = (CATEGORIES as readonly string[]).includes(rawCategory)
    ? (rawCategory as Category)
    : 'Clean';
  const confidence =
    typeof parsed.confidence === 'number' && parsed.confidence >= 0 && parsed.confidence <= 1
      ? parsed.confidence
      : null;
  const reason =
    typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 120) : 'No explanation returned.';

  if (category !== 'Clean') {
    const day = new Date().toISOString().slice(0, 10);
    await db.rpc('vaultis_bump_threat', { p_day: day, p_category: category, p_delta: 1 });
    // The caller's own verdict log, so the Threat Shield feed has real rows.
    await db.insert('threat_logs', {
      profile_id: profile.id,
      domain: target,
      threat_category: LOG_CATEGORY[category],
      ai_confidence_score: confidence ?? 0,
    });
  }

  return {
    domain: target,
    category,
    verdict: category === 'Clean' ? 'allowed' : 'blocked',
    confidence,
    reason,
    /** The verdict is real AI output; enforcement happens on a live resolver, which is not wired yet. */
    enforced: false,
    simulated: true,
  };
}
