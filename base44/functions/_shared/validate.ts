/**
 * Strict input validation. Every function validates its whole body against an
 * allowlist of keys and types; anything unexpected is rejected instead of
 * silently ignored. Validators throw ApiError('invalid_input', ...).
 */
import { ApiError } from './errors.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const DOMAIN_RE = /^(?=.{4,253}$)(?!-)[a-z0-9-]{1,63}(\.(?!-)[a-z0-9-]{1,63})+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;

function bad(message: string, field?: string): never {
  throw new ApiError('invalid_input', message, field);
}

export type Body = Record<string, unknown>;

/** Accepts only a plain object whose keys are all in `allowed`. */
export function object(value: unknown, allowed: readonly string[], label = 'request'): Body {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    bad(`Send the ${label} as a JSON object.`);
  }
  const body = value as Body;
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) bad(`Unknown field "${key}".`, key);
  }
  return body;
}

export function str(
  value: unknown,
  field: string,
  opts: { min?: number; max?: number; pattern?: RegExp; patternHint?: string } = {},
): string {
  const { min = 1, max = 400, pattern, patternHint } = opts;
  if (typeof value !== 'string') bad(`${field} must be text.`, field);
  const text = value.trim();
  if (text.length < min) bad(`${field} is too short.`, field);
  if (text.length > max) bad(`${field} must be ${max} characters or fewer.`, field);
  if (pattern && !pattern.test(text)) bad(patternHint ?? `${field} is not in a valid format.`, field);
  return text;
}

export function optionalStr(value: unknown, field: string, opts: Parameters<typeof str>[2] = {}) {
  return value === undefined || value === null ? undefined : str(value, field, opts);
}

export function oneOf<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    bad(`${field} must be one of: ${allowed.join(', ')}.`, field);
  }
  return value as T;
}

export function bool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') bad(`${field} must be true or false.`, field);
  return value;
}

export function int(value: unknown, field: string, opts: { min?: number; max?: number } = {}): number {
  const { min = 0, max = 1_000_000 } = opts;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    bad(`${field} must be a whole number between ${min} and ${max}.`, field);
  }
  return value;
}

export function email(value: unknown): string {
  return str(value, 'email', {
    max: 254,
    pattern: EMAIL_RE,
    patternHint: 'Enter a valid email address, for example you@example.com.',
  }).toLowerCase();
}

export function uuid(value: unknown, field: string): string {
  return str(value, field, { max: 36, pattern: UUID_RE, patternHint: `${field} is not a valid id.` });
}

export function slug(value: unknown, field: string): string {
  return str(value, field, {
    max: 64,
    pattern: SLUG_RE,
    patternHint: `${field} may only contain lowercase letters, numbers, dots, dashes and underscores.`,
  });
}

/** A bare hostname. Rejects schemes, paths, ports, spaces and wildcards. */
export function domain(value: unknown): string {
  const text = str(value, 'domain', {
    min: 4,
    max: 253,
    pattern: DOMAIN_RE,
    patternHint: 'Enter a bare domain such as example.com — no https://, path or port.',
  });
  return text.toLowerCase();
}

export function array<T>(value: unknown, field: string, opts: { max: number; of: (item: unknown, field: string) => T }): T[] {
  if (!Array.isArray(value)) bad(`${field} must be a list.`, field);
  if (value.length > opts.max) bad(`${field} may contain at most ${opts.max} items.`, field);
  return value.map((item, index) => opts.of(item, `${field}[${index}]`));
}

export function password(value: unknown): string {
  if (typeof value !== 'string') bad('password must be text.', 'password');
  if (value.length < 10) bad('Use at least 10 characters for your password.', 'password');
  if (value.length > 200) bad('password must be 200 characters or fewer.', 'password');
  return value;
}
