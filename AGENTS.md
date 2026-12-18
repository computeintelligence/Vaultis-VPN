# Vaultis — working notes for future sessions

Vaultis is a VPN control plane: the web app generates real WireGuard configurations
and manages accounts, servers, per-device settings, AI features and an operator
console. Tunnel provisioning goes through the node-agent adapter, which in this stack
talks to a real WireGuard node (`wg-node`); the browser itself never carries traffic,
a device does, with the config the app issues.

## Layout

- `web/` — React + Vite frontend. The design system in `src/styles/app.css` is taken
  from the uploaded prototype; everything below the marked line is additive.
  `src/api/vaultis.ts` is the only way the UI talks to the backend.
- `base44/functions/<name>/entry.ts` — one handler per backend function, all returning
  `{ ok, data, error }`. Shared code in `base44/functions/_shared/`.
- `base44/server.ts` — wires HTTP to those handlers and resolves the session cookie.
- `node-agent/server.mjs` — the agent that runs on a VPN node: it owns the `wg0`
  interface and is the only source of truth for "is this peer real?". Its container
  image and entrypoint live in the Base44 environment configuration, not here.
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
- **Tunnels are real.** `NODE_AGENT_MODE=live` (this stack's default) sends every
  provision/revoke/connect to `NODE_AGENT_URL` with `NODE_AGENT_TOKEN`, and
  `connectTunnel` reports `protected: true` only when the node lists the peer **and**
  reports a handshake — a peer that was merely created is not protection. When a
  config is built, the node's own public key overrides `servers.public_key`, and the
  client endpoint is the node's `public_ip`, else `NODE_ENDPOINT_HOST`/`NODE_ENDPOINT_PORT`.
  An internal name such as the stack default `wg-node` is refused — a phone fails on it
  with "Unable to resolve DNS hostname" — so issuing a device returns a clear error
  until a node has a public address (register one with its IP under Network Ops → Add
  Node, or set `NODE_ENDPOINT_HOST`). `NODE_AGENT_MODE=simulated`
  turns all of that off without code changes and every affected screen says so.
  Multi-hop keeps entry and exit distinct: the Servers screen swaps them, and
  `assistantApply` picks another exit and says so.
- **Revocation fails closed.** `revokeDevice` makes the node drop the key before it
  marks the row revoked, and errors if the node still lists it. Deleting a profile
  cascades its device rows but does not touch the node, so remove those peers with
  `docker exec vaultis-wg-node-1 wg set wg0 peer <key> remove`.
- **The node blocks ads at DNS.** The `wg-node` container runs dnsmasq on
  `10.66.0.1:53` with the blocklist kept in the environment config, and the API
  puts that address in every config it issues (`buildConfig`'s `dns`, taken from
  the node's own `/health`), so a connected device's lookups — and its ad
  blocking — stay inside the tunnel. Blocked domains answer `0.0.0.0`/`::` for
  the domain and all subdomains; the counts on Threat Shield are read from
  dnsmasq's log through the agent's `/dns/stats`. A device issued before the
  blocker existed keeps its old resolver until its keys are rotated.
- **A browser tab cannot be tunnelled.** The Leak Audit measures the browser's
  real address (IP echo, STUN, resolver) and reports "Exposed" unless that
  address equals the node's egress IP. Keep it measured; do not script a pass.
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
docker exec vaultis-wg-node-1 wg show wg0    # the node's real interface and peers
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
