/**
 * Applies supabase/migrations/*.sql through the Supabase Management API.
 * Runs once per stack boot as a compose one-shot; every statement is idempotent.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const token = process.env.SUPABASE_ACCESS_TOKEN ?? '';

if (!url) {
  console.error('[migrate] SUPABASE_URL is missing. Cannot apply migrations.');
  process.exit(1);
}

const projectRef = new URL(url).hostname.split('.')[0];

if (!token) {
  console.warn('[migrate] SUPABASE_ACCESS_TOKEN is not set — assuming the schema is already applied.');
  process.exit(0);
}

const dir = 'supabase/migrations';
const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();

for (const file of files) {
  const query = await readFile(join(dir, file), 'utf8');
  const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    console.error(`[migrate] ${file} failed (${response.status}): ${detail}`);
    process.exit(1);
  }
  console.log(`[migrate] applied ${file}`);
}

console.log('[migrate] schema is up to date');
