# Vaultis — working notes for future sessions

Vaultis is a VPN control plane: the web app generates real WireGuard configurations
and manages accounts, servers, per-device settings, AI features and an operator
console. It cannot itself carry VPN traffic, so tunnel provisioning goes through a
node-agent adapter that runs in simulated mode until real nodes exist.

## Layout

- `web/` — React + Vite frontend. The design system in `src/styles/app.css` is taken
  from the uploaded prototype; everything below the marked line is additive.
  `src/api/vaultis.ts` is the only way the UI talks to the backend.
- `base44/functions/<name>/entry.ts` — one handler per backend function, all returning
  `{ ok, data, error }`. Shared code in `base44/functions/_shared/`.
- `base44/server.ts` — wires HTTP to those handlers and resolves the session cookie.
- `supabase/migrations/` — schema, applied by the `migrate` service on every boot.
- `scripts/apply-migrations.mjs` — runs the SQL through the Supabase Management API.

## Things that are not obvious

- **There is no Base44 hosted runtime here.** Authentication is implemented in
  `_shared/auth.ts` (scrypt passwords, opaque session token in an httpOnly cookie,
  only its SHA-256 stored). The functions keep the intended contract —
  `me()`, `requireUser()`, `requireAdmin()`, profile resolved by
  `profiles.base44_user_id` — so swapping in the platform's auth means changing
  that one file.
- **`profiles.base44_user_id` is plain text, not a foreign key.** Deleting a row from
  `vaultis_users` does *not* remove its profile. Delete the profile instead: it
  cascades to devices, preferences, subscriptions, split-tunnel rows and assistant
  changes.
- **RLS is enabled on every table with no policies**, and `anon`/`authenticated` have
  no privileges. Only the service role (backend) can read anything. Never add a
  browser-side Supabase call.
- **The first account on a fresh deployment becomes the operator** (`role = 'admin'`),
  which is what unlocks Network Ops.
- **Workers AI answers in two shapes.** A `messages` request returns
  `result.choices[0].message.content`; a `prompt` request returns `result.response`.
  `_shared/cfAi.ts` accepts both. Model ids come from `CF_MODEL_ASSISTANT` /
  `CF_MODEL_CLASSIFIER`, defaulting in `.env.base44-defaults`.
- **`NODE_AGENT_MODE=simulated`** makes `connectTunnel` report `protected: false`, so
  no screen can claim a device is tunnelled. Multi-hop keeps entry and exit distinct:
  the Servers screen swaps them, and `assistantApply` picks another exit and says so.
- **Privacy invariants**: no browsing history, source IPs, connection timestamps or
  traffic volumes are stored. `threat_counters` is `(day, category, count)` only.
  The Threat Shield feed and the assistant chat live in `web/src/session/store.ts`,
  in memory, and are lost on reload by design. Do not add request-body logging to
  `classifyDomain`, `assistantInterpret` or `assistantApply`.

## Running and checking

```bash
docker compose -f docker-compose.base44.yml up -d
docker compose -f docker-compose.base44.yml ps
curl -s http://localhost:8787/api/health     # {"ok":true,"storage":"configured"}
```

The web service runs `vite` on 5173 (published on host 3000) against the bind-mounted
source, so edits hot-reload. The API runs `tsx watch` and restarts itself. First boot
takes ~40s because dependencies install into named volumes.

Sandbox-only settings are environment driven, with no preview-gated source edits:
Vite's host allowlist is built in `vite.config.ts` from `BASE44_SANDBOX_HOST_DOMAIN`
and `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`, both passed through compose.

Typecheck either package inside its container:

```bash
docker compose -f docker-compose.base44.yml exec -T web npx tsc --noEmit
docker compose -f docker-compose.base44.yml exec -T api npx tsc --noEmit
```
