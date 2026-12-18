/**
 * Minimal Supabase REST client. Runs only on the backend, always with the
 * service-role key, which must never reach the browser.
 */
import { ApiError } from './errors.ts';

const TIMEOUT_MS = 8_000;

function baseUrl(): string {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '';
  return url.replace(/\/+$/, '');
}

function serviceKey(): string {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
}

export function isConfigured(): boolean {
  return Boolean(baseUrl() && serviceKey());
}

function assertConfigured(): void {
  if (!isConfigured()) {
    throw new ApiError(
      'service_unavailable',
      'Vaultis storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the API service.',
    );
  }
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const key = serviceKey();
  return {
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    accept: 'application/json',
    ...extra,
  };
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  assertConfigured();
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/rest/v1/${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(
      'upstream_error',
      'Vaultis storage did not respond in time. Try again in a moment.',
    );
  }

  const text = await response.text();
  if (!response.ok) {
    // Never echo the upstream body: it can contain row data.
    throw new ApiError(
      response.status === 409 ? 'conflict' : 'upstream_error',
      response.status === 409
        ? 'That record already exists.'
        : 'Vaultis storage rejected the request. Try again in a moment.',
    );
  }
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('upstream_error', 'Vaultis storage returned an unreadable response.');
  }
}

/** SELECT with a PostgREST query string, e.g. `profile_id=eq.<uuid>&select=*`. */
export function select<T>(table: string, query: string): Promise<T[]> {
  return request<T[]>(`${table}?${query}`, { method: 'GET', headers: headers() });
}

export async function selectOne<T>(table: string, query: string): Promise<T | null> {
  const rows = await select<T>(table, query);
  return rows[0] ?? null;
}

export function insert<T>(table: string, rows: Record<string, unknown> | Record<string, unknown>[]): Promise<T[]> {
  return request<T[]>(table, {
    method: 'POST',
    headers: headers({ prefer: 'return=representation' }),
    body: JSON.stringify(rows),
  });
}

export function upsert<T>(
  table: string,
  rows: Record<string, unknown> | Record<string, unknown>[],
  onConflict: string,
): Promise<T[]> {
  return request<T[]>(`${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: 'POST',
    headers: headers({ prefer: 'resolution=merge-duplicates,return=representation' }),
    body: JSON.stringify(rows),
  });
}

export function update<T>(table: string, query: string, patch: Record<string, unknown>): Promise<T[]> {
  return request<T[]>(`${table}?${query}`, {
    method: 'PATCH',
    headers: headers({ prefer: 'return=representation' }),
    body: JSON.stringify(patch),
  });
}

export function remove(table: string, query: string): Promise<undefined> {
  return request<undefined>(`${table}?${query}`, { method: 'DELETE', headers: headers() });
}

export function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  return request<T>(`rpc/${fn}`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(args),
  });
}

/** Escapes a value for use inside a PostgREST `eq.` filter. */
export function eq(value: string): string {
  return encodeURIComponent(value);
}
