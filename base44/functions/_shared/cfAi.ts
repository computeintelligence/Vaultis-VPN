/**
 * Cloudflare Workers AI client. Backend only — the token never leaves the server.
 * One helper for every AI call: 8s timeout, exactly one retry, and a typed error
 * so a function can turn a failure into a clear message instead of a hang.
 */
export type CfAiFailure = 'not_configured' | 'timeout' | 'upstream_error' | 'invalid_response';

export class CfAiError extends Error {
  readonly code: CfAiFailure;

  constructor(code: CfAiFailure, message: string) {
    super(message);
    this.name = 'CfAiError';
    this.code = code;
  }
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

const TIMEOUT_MS = 8_000;

function accountId(): string {
  return process.env.CLOUDFLARE_ACCOUNT_ID ?? process.env.CF_ACCOUNT_ID ?? '';
}

function apiToken(): string {
  return process.env.CLOUDFLARE_AI_TOKEN ?? process.env.CF_API_TOKEN ?? '';
}

export function assistantModel(): string {
  return process.env.CF_MODEL_ASSISTANT?.trim() || '@cf/meta/llama-3.1-8b-instruct';
}

export function classifierModel(): string {
  return process.env.CF_MODEL_CLASSIFIER?.trim() || '@cf/meta/llama-3.1-8b-instruct';
}

export function isConfigured(): boolean {
  return Boolean(accountId() && apiToken());
}

async function attempt(
  model: string,
  messages: ChatMessage[],
  opts: { maxTokens: number; temperature: number },
): Promise<string> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId()}/ai/run/${model}`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiToken()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messages,
        max_tokens: opts.maxTokens,
        temperature: opts.temperature,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );

  if (response.status === 429) {
    throw new CfAiError('upstream_error', 'The AI service is rate limited right now. Try again shortly.');
  }
  if (!response.ok) {
    throw new CfAiError('upstream_error', 'The AI service returned an error. Try again in a moment.');
  }

  const payload = (await response.json().catch(() => null)) as
    | {
        result?: {
          response?: unknown;
          choices?: { message?: { content?: unknown } }[];
        };
      }
    | null;

  // Workers AI answers with `response` for plain prompts and with an
  // OpenAI-compatible `choices` array when messages are sent.
  const result = payload?.result;
  const fromResponse = typeof result?.response === 'string' ? result.response : '';
  const fromChoice = result?.choices?.[0]?.message?.content;
  const text = fromResponse.trim() || (typeof fromChoice === 'string' ? fromChoice.trim() : '');

  if (!text) {
    throw new CfAiError('invalid_response', 'The AI service returned an empty answer. Try rephrasing.');
  }
  return text;
}

/** Runs a chat completion with a single retry on timeout or upstream failure. */
export async function runChat(
  model: string,
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  if (!isConfigured()) {
    throw new CfAiError(
      'not_configured',
      'AI is not configured yet. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_AI_TOKEN to enable it.',
    );
  }
  const settings = { maxTokens: opts.maxTokens ?? 320, temperature: opts.temperature ?? 0.2 };

  try {
    return await attempt(model, messages, settings);
  } catch (error) {
    const retryable =
      error instanceof CfAiError && (error.code === 'timeout' || error.code === 'upstream_error');
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    if (!retryable && !timedOut) throw error;

    try {
      return await attempt(model, messages, settings);
    } catch (second) {
      if (second instanceof Error && second.name === 'TimeoutError') {
        throw new CfAiError('timeout', 'The AI service took too long to answer. Try again.');
      }
      throw second;
    }
  }
}

/** Pulls the first JSON object out of a model answer that may include prose or fences. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? text).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
