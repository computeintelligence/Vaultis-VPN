import type { Session } from './auth.ts';

/**
 * What every function handler receives. `auth` is the resolved caller or null;
 * `token` is the raw session cookie so a handler can end that session;
 * `setSession` writes (or clears) the session cookie.
 */
export type Ctx = {
  body: unknown;
  auth: Session | null;
  token?: string;
  setSession: (token: string | null) => void;
};

export type Handler = (ctx: Ctx) => Promise<unknown>;
