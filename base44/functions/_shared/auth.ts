/**
 * Authentication and authorization.
 *
 * The platform's built-in auth is not available to a self-hosted deployment, so
 * this layer provides the same contract the functions are written against:
 * `me()` returns the caller, `requireUser()` rejects anonymous calls, and
 * `requireAdmin()` additionally demands `role === 'admin'`. Users live in
 * Supabase (`vaultis_users`) and a Vaultis profile is resolved for every caller
 * by `profiles.base44_user_id`, which is the only identity every query filters on.
 *
 * Sessions are opaque 32-byte tokens in an httpOnly cookie; only a SHA-256 hash
 * is stored, so a database leak cannot be replayed as a session.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError } from './errors.ts';
import * as db from './supabase.ts';

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

export const SESSION_COOKIE = 'vaultis_session';
const SESSION_DAYS = 30;
const KEYLEN = 64;

export type AuthUser = {
  id: string;
  email: string;
  display_name: string;
  created_at: string;
};

export type Profile = {
  id: string;
  base44_user_id: string;
  display_name: string;
  username: string;
  role: 'member' | 'admin';
  plan_code: string;
  trial_ends_at: string | null;
  created_at: string;
};

export type Session = { user: AuthUser; profile: Profile };

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(plain, salt, KEYLEN);
  return `scrypt$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const [scheme, saltPart, hashPart] = stored.split('$');
  if (scheme !== 'scrypt' || !saltPart || !hashPart) return false;
  const expected = Buffer.from(hashPart, 'base64');
  const derived = await scrypt(plain, Buffer.from(saltPart, 'base64'), expected.length);
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert('vaultis_sessions', {
    token_hash: tokenHash(token),
    user_id: userId,
    expires_at: expiresAt.toISOString(),
  });
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  await db.remove('vaultis_sessions', `token_hash=eq.${tokenHash(token)}`);
}

/** Resolves the caller from a session cookie, or null when anonymous. */
export async function me(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  const session = await db.selectOne<{ user_id: string; expires_at: string }>(
    'vaultis_sessions',
    `token_hash=eq.${tokenHash(token)}&select=user_id,expires_at`,
  );
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await destroySession(token);
    return null;
  }

  const user = await db.selectOne<AuthUser>(
    'vaultis_users',
    `id=eq.${db.eq(session.user_id)}&select=id,email,display_name,created_at`,
  );
  if (!user) return null;

  const profile = await getProfile(user);
  return { user, profile };
}

/**
 * The caller's profile, keyed by the authenticated user id. Created on first use
 * so a user row and its profile can never drift apart.
 */
export async function getProfile(user: AuthUser): Promise<Profile> {
  const existing = await db.selectOne<Profile>(
    'profiles',
    `base44_user_id=eq.${db.eq(user.id)}&select=*`,
  );
  if (existing) return existing;

  const username = await uniqueUsername(user.email);
  const [created] = await db.insert<Profile>('profiles', {
    base44_user_id: user.id,
    display_name: user.display_name,
    username,
    plan_code: 'trial',
    trial_ends_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  });
  return created;
}

async function uniqueUsername(email: string): Promise<string> {
  const stem = email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'vaultis';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = `${stem}${Math.floor(1000 + Math.random() * 8999)}`;
    const clash = await db.selectOne('profiles', `username=eq.${db.eq(candidate)}&select=id`);
    if (!clash) return candidate;
  }
  return `${stem}${Date.now().toString(36)}`;
}

export function requireUser(session: Session | null): Session {
  if (!session) {
    throw new ApiError('unauthenticated', 'Sign in to continue.');
  }
  return session;
}

export function requireAdmin(session: Session | null): Session {
  const authed = requireUser(session);
  if (authed.profile.role !== 'admin') {
    throw new ApiError('forbidden', 'This area is for Vaultis operators. Ask an operator to grant your account the admin role.');
  }
  return authed;
}
