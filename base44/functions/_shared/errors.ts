/**
 * One error type for the whole backend so every function returns the same
 * `{ ok: false, error: { code, message } }` envelope with a useful HTTP status.
 * Messages are written for a person: what went wrong and how to fix it.
 */
export type ErrorCode =
  | 'invalid_input'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'upstream_error'
  | 'service_unavailable'
  | 'internal_error';

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  upstream_error: 502,
  service_unavailable: 503,
  internal_error: 500,
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly field?: string;

  constructor(code: ErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = STATUS[code];
    this.field = field;
  }
}

export type ApiFailure = {
  ok: false;
  error: { code: ErrorCode; message: string; field?: string };
};

export type ApiSuccess<T> = { ok: true; data: T };

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export function success<T>(data: T): ApiSuccess<T> {
  return { ok: true, data };
}

export function failure(error: ApiError): ApiFailure {
  const body: ApiFailure = {
    ok: false,
    error: { code: error.code, message: error.message },
  };
  if (error.field) body.error.field = error.field;
  return body;
}
