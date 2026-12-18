import { requireUser } from '../_shared/auth.ts';
import { sanitizeChanges } from '../_shared/assistant.ts';
import { CfAiError, assistantModel, parseJsonObject, runChat } from '../_shared/cfAi.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import * as limiter from '../_shared/limiter.ts';
import { splitTunnelApps } from '../_shared/prefs.ts';
import { listServerRows } from '../_shared/servers.ts';
import { object, str } from '../_shared/validate.ts';

/**
 * Turns one plain-English request into a validated change set.
 * The text is used in memory and never written anywhere or logged.
 */
export default async function assistantInterpret(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['text'], 'assistant request');
  const text = str(body.text, 'text', { min: 3, max: 400 });

  const throttle = limiter.consume(`assistant:${profile.id}`, 15, 60_000);
  if (!throttle.allowed) {
    throw new ApiError('rate_limited', 'Give me a moment — too many requests at once. Try again in a minute.');
  }

  const [servers, apps] = await Promise.all([listServerRows(), splitTunnelApps(profile.id)]);
  const serverList = servers.map((server) => `${server.id} (${server.city}, ${server.country_code})`).join(', ');
  const appList = apps.map((app) => `${app.app_id} (${app.label})`).join(', ');

  const system = [
    'You configure a VPN. Convert the request into JSON only, no prose and no code fences.',
    'Allowed keys and values:',
    `entryServerId: one of ${serverList}.`,
    `exitServerId: one of ${serverList}.`,
    'multiHop: boolean.',
    'killSwitch: boolean.',
    'threatShield: boolean.',
    'obfuscation: boolean.',
    'protocol: "WireGuard" | "OpenVPN" | "Shadowsocks".',
    `splitTunnelAppId: one of ${appList}.`,
    'splitTunnelThrough: boolean — true means that app uses the VPN, false means it bypasses the VPN.',
    'Rules:',
    'entryServerId and exitServerId must be different whenever multiHop is true.',
    'Change at most one app: use the first app the request names, and mention any others in the reply.',
    'Only include keys the request actually asks to change.',
    'Shape: {"reply":"<one short sentence confirming what you did>","changes":{...}}',
    'Use an empty changes object when the request asks for something you cannot set.',
  ].join(' ');

  let answer: string;
  try {
    answer = await runChat(
      assistantModel(),
      [
        { role: 'system', content: system },
        { role: 'user', content: text },
      ],
      { maxTokens: 300, temperature: 0.1 },
    );
  } catch (error) {
    if (error instanceof CfAiError) throw new ApiError('upstream_error', error.message);
    throw error;
  }

  const parsed = parseJsonObject(answer) ?? {};
  const { changes } = sanitizeChanges(parsed.changes, {
    serverIds: new Set(servers.map((server) => server.id)),
    appIds: new Set(apps.map((app) => app.app_id)),
  });

  const reply =
    typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.trim().slice(0, 240)
      : 'Here is what I can change.';

  return { reply, changes };
}
