-- AI control plane: Docker exit nodes, richer client devices and a threat log.
-- Idempotent, like the earlier migrations: re-applied on every boot.

-- ---------------------------------------------------------------------------
-- VPNNode: a Docker exit server the control plane manages.
-- management_api_secret is the bearer token for the node's management API and
-- is never returned to the browser.
-- ---------------------------------------------------------------------------
create table if not exists vpn_nodes (
  id text primary key,
  server_id text references servers (id) on delete set null,
  name text not null,
  country_code text not null,
  city text not null,
  public_ip text,
  wg_port integer not null default 51820,
  management_api_url text,
  management_api_secret text,
  provider text not null default 'Custom'
    check (provider in ('Oracle', 'DigitalOcean', 'Vultr', 'Hetzner', 'AbsoluteHosting', 'Custom')),
  status text not null default 'provisioning'
    check (status in ('online', 'degraded', 'provisioning', 'offline')),
  cpu_load_percent numeric not null default 0,
  bandwidth_used_gb numeric not null default 0,
  bandwidth_limit_gb numeric not null default 1000,
  latency_ms integer not null default 0,
  active_peers_count integer not null default 0,
  ai_health_score integer not null default 100 check (ai_health_score between 0 and 100),
  webhook_key text not null default encode(gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists vpn_nodes_status_idx on vpn_nodes (status);
alter table vpn_nodes add column if not exists webhook_key text not null default encode(gen_random_bytes(16), 'hex');

-- ---------------------------------------------------------------------------
-- ClientDevice: the existing devices table gains the control-plane fields.
-- The private key is still never stored; only the public key is kept.
-- ---------------------------------------------------------------------------
alter table devices add column if not exists vpn_node_id text references vpn_nodes (id) on delete set null;
alter table devices add column if not exists wg_client_id text;
alter table devices add column if not exists ai_dns_shield_enabled boolean not null default true;
alter table devices add column if not exists split_tunnel_rules jsonb not null default '[]'::jsonb;
alter table devices add column if not exists last_handshake timestamptz;

-- ---------------------------------------------------------------------------
-- ThreatLog: AI DNS verdicts. profile_id is null for batches a node reports on
-- its own (a node cannot know which account a query belonged to).
-- ---------------------------------------------------------------------------
create table if not exists threat_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references profiles (id) on delete cascade,
  node_id text references vpn_nodes (id) on delete set null,
  domain text not null,
  threat_category text not null
    check (threat_category in ('phishing', 'malware', 'tracker', 'zero_day_anomaly')),
  ai_confidence_score numeric not null default 0 check (ai_confidence_score between 0 and 1),
  blocked_at timestamptz not null default now()
);
create index if not exists threat_logs_profile_idx on threat_logs (profile_id, blocked_at desc);
create index if not exists threat_logs_blocked_idx on threat_logs (blocked_at desc);

do $$
declare t text;
begin
  foreach t in array array['vpn_nodes', 'threat_logs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Fleet seed. Rows are the catalogue's servers as Docker exit nodes; the
-- management API URL is left null for the node served by NODE_AGENT_URL.
-- ---------------------------------------------------------------------------
insert into vpn_nodes
  (id, server_id, name, country_code, city, public_ip, provider, status,
   cpu_load_percent, bandwidth_used_gb, bandwidth_limit_gb, latency_ms,
   active_peers_count, ai_health_score)
values
  ('node-fra-1', 'fra-1', 'Frankfurt - Node 01', 'DE', 'Frankfurt', null, 'Hetzner', 'online',
   38, 412, 2000, 12, 128, 94),
  ('node-lon-1', 'lon-1', 'London - Node 01', 'GB', 'London', null, 'DigitalOcean', 'online',
   57, 1240, 2000, 18, 204, 86),
  ('node-mad-1', 'mad-1', 'Madrid - Node 01', 'ES', 'Madrid', null, 'Vultr', 'online',
   44, 310, 1000, 22, 96, 88),
  ('node-nyc-1', 'nyc-1', 'New York - Node 01', 'US', 'New York', null, 'Oracle', 'online',
   71, 1650, 2000, 64, 241, 74),
  ('node-syd-1', 'syd-1', 'Sydney - Node 01', 'AU', 'Sydney', null, 'DigitalOcean', 'online',
   29, 180, 1000, 31, 58, 91),
  ('node-ist-1', 'ist-1', 'Istanbul - Node 01', 'TR', 'Istanbul', null, 'Custom', 'degraded',
   88, 940, 1000, 48, 173, 52)
on conflict (id) do update
  set name = excluded.name,
      server_id = excluded.server_id,
      country_code = excluded.country_code,
      city = excluded.city,
      provider = excluded.provider,
      bandwidth_limit_gb = excluded.bandwidth_limit_gb;

-- Link existing devices to the node behind their server, so the fleet panel and
-- the smart router see the same world the devices already use.
update devices d
   set vpn_node_id = n.id
  from vpn_nodes n
 where n.server_id = d.server_id
   and d.vpn_node_id is null;

notify pgrst, 'reload schema';
