-- Vaultis schema. Idempotent: safe to re-apply on every boot.
-- Every table is locked down with RLS and no policies, and the anon/authenticated
-- roles have no privileges, so the browser can never read Vaultis data directly.
-- Only the backend (service role) touches these tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Accounts. Passwords are scrypt hashes produced by the backend auth layer.
-- ---------------------------------------------------------------------------
create table if not exists vaultis_users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  display_name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists vaultis_users_email_key on vaultis_users (lower(email));

create table if not exists vaultis_sessions (
  token_hash text primary key,
  user_id uuid not null references vaultis_users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists vaultis_sessions_user_idx on vaultis_sessions (user_id);

create table if not exists profiles (
  id uuid primary key default gen_random_uuid(),
  base44_user_id text not null unique,
  display_name text not null,
  username text not null unique,
  role text not null default 'member' check (role in ('member', 'admin')),
  plan_code text not null default 'trial',
  trial_ends_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------
create table if not exists plans (
  code text primary key,
  name text not null,
  price_cents integer not null default 0,
  interval text not null check (interval in ('month', 'year')),
  max_devices integer not null default 1,
  tagline text not null default '',
  features jsonb not null default '[]'::jsonb,
  sort_order integer not null default 0
);

create table if not exists servers (
  id text primary key,
  city text not null,
  country_code text not null,
  flag text not null,
  region text not null,
  load_pct integer not null default 0,
  latency_ms integer not null default 0,
  ram_only boolean not null default true,
  public_key text not null,
  endpoint_host text not null,
  endpoint_port integer not null default 51820,
  status text not null default 'online' check (status in ('online', 'degraded', 'offline')),
  signal_bars integer not null default 4 check (signal_bars between 1 and 4),
  sort_order integer not null default 0
);
alter table servers add column if not exists signal_bars integer not null default 4;

create table if not exists subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles (id) on delete cascade,
  plan_code text not null references plans (code),
  status text not null default 'active' check (status in ('active', 'canceled', 'simulated')),
  started_at timestamptz not null default now(),
  renews_at timestamptz,
  simulated boolean not null default true
);
create index if not exists subscriptions_profile_idx on subscriptions (profile_id);

-- ---------------------------------------------------------------------------
-- Per-account preferences (settings, never traffic data)
-- ---------------------------------------------------------------------------
create table if not exists server_preferences (
  profile_id uuid primary key references profiles (id) on delete cascade,
  entry_server_id text references servers (id),
  exit_server_id text references servers (id),
  multi_hop boolean not null default false,
  activity text not null default 'Browsing' check (activity in ('Browsing', '4K streaming', 'Gaming')),
  protocol text not null default 'WireGuard' check (protocol in ('WireGuard', 'OpenVPN', 'Shadowsocks')),
  updated_at timestamptz not null default now()
);

create table if not exists device_settings (
  profile_id uuid primary key references profiles (id) on delete cascade,
  kill_switch boolean not null default true,
  threat_shield boolean not null default true,
  obfuscation boolean not null default true,
  protocol text not null default 'WireGuard' check (protocol in ('WireGuard', 'OpenVPN', 'Shadowsocks')),
  split_tunnel_mode text not null default 'exclude' check (split_tunnel_mode in ('exclude', 'include')),
  updated_at timestamptz not null default now()
);

-- WireGuard peers. Only the public key and the assigned tunnel address are kept;
-- the private key exists once, in the config handed to the user at creation.
create table if not exists devices (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles (id) on delete cascade,
  name text not null,
  platform text not null check (platform in ('phone', 'desktop', 'tablet', 'router')),
  public_key text not null,
  assigned_ip text not null,
  server_id text references servers (id),
  provision_status text not null default 'simulated' check (provision_status in ('simulated', 'provisioned', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists devices_profile_idx on devices (profile_id);

create table if not exists split_tunnel_apps (
  profile_id uuid not null references profiles (id) on delete cascade,
  app_id text not null,
  label text not null,
  color text not null,
  glyph text not null,
  through_vpn boolean not null default true,
  primary key (profile_id, app_id)
);

-- ---------------------------------------------------------------------------
-- Anonymous aggregates only: no user id, no device id, no timestamps per request.
-- ---------------------------------------------------------------------------
create table if not exists threat_counters (
  day date not null,
  category text not null,
  count integer not null default 0,
  primary key (day, category)
);

-- Only the validated settings changes an assistant request produced, never the text.
create table if not exists assistant_changes (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references profiles (id) on delete cascade,
  field text not null,
  value text not null,
  applied_at timestamptz not null default now()
);
create index if not exists assistant_changes_profile_idx on assistant_changes (profile_id);

-- Operator console events. No user or device identity is stored.
create table if not exists ops_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  message text not null,
  outcome text not null default 'agent',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Lock everything down. The service role bypasses RLS; nobody else gets access.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'vaultis_users','vaultis_sessions','profiles','plans','servers','subscriptions',
    'server_preferences','device_settings','devices','split_tunnel_apps',
    'threat_counters','assistant_changes','ops_events'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Catalog seed
-- ---------------------------------------------------------------------------
insert into plans (code, name, price_cents, interval, max_devices, tagline, features, sort_order) values
  ('trial',       'Free trial',   0,    'month', 1, '3 days, no ads, every server',
   '["1 device","3-day trial","All server locations"]'::jsonb, 0),
  ('premium-1m',  'Premium',      999,  'month', 5, 'Everything, billed monthly',
   '["5 devices","All server locations","Multi-hop","Threat Shield AI","Split tunnelling"]'::jsonb, 1),
  ('premium-1y',  'Premium annual', 7900, 'year', 10, 'Best value, two months free',
   '["10 devices","All server locations","Multi-hop","Threat Shield AI","Split tunnelling","Priority routing"]'::jsonb, 2)
on conflict (code) do update
  set name = excluded.name,
      price_cents = excluded.price_cents,
      interval = excluded.interval,
      max_devices = excluded.max_devices,
      tagline = excluded.tagline,
      features = excluded.features,
      sort_order = excluded.sort_order;

insert into servers (id, city, country_code, flag, region, load_pct, latency_ms, ram_only, public_key, endpoint_host, endpoint_port, status, signal_bars, sort_order) values
  ('fra-1', 'Frankfurt',  'DE', '🇩🇪', 'Europe',        42, 12, true, 'Qk3nH0m2TgV1sYq7XrLpZa8dCvW4uNjFbEoIhRt5SyM=', 'fra-1.node.vaultis.net',    51820, 'online',   4, 1),
  ('lon-1', 'London',     'GB', '🇬🇧', 'Europe',        55, 18, true, 'Hq8vT2pLrN5xZaW1sYq7XkLpZa8dCvW4uNjFbEoIhRt=', 'lon-1.node.vaultis.net',    51820, 'online',   4, 2),
  ('syd-1', 'Australia',  'AU', '🇦🇺', 'Asia Pacific',  31, 31, true, 'Jd4mYq7XrLpZa8dCvW4uNjFbEoIhRt5SyMk3nH0m2TgV=', 'syd-1.node.vaultis.net',    51820, 'online',   3, 3),
  ('mad-1', 'Spain',      'ES', '🇪🇸', 'Europe',        48, 22, true, 'LpZa8dCvW4uNjFbEoIhRt5SyMk3nH0m2TgV1sYq7XrN=', 'mad-1.node.vaultis.net',    51820, 'online',   4, 4),
  ('ist-1', 'Turkey',     'TR', '🇹🇷', 'Europe',        76, 48, true, 'NjFbEoIhRt5SyMk3nH0m2TgV1sYq7XrLpZa8dCvW4u=', 'ist-1.node.vaultis.net',    51820, 'degraded', 2, 5),
  ('nyc-1', 'New York',   'US', '🇺🇸', 'Americas',      67, 64, true, 'Rt5SyMk3nH0m2TgV1sYq7XrLpZa8dCvW4uNjFbEoIh=', 'nyc-1.node.vaultis.net',    51820, 'online',   4, 6)
on conflict (id) do update
  set city = excluded.city,
      country_code = excluded.country_code,
      flag = excluded.flag,
      region = excluded.region,
      ram_only = excluded.ram_only,
      public_key = excluded.public_key,
      endpoint_host = excluded.endpoint_host,
      endpoint_port = excluded.endpoint_port,
      status = excluded.status,
      signal_bars = excluded.signal_bars,
      sort_order = excluded.sort_order;

-- Anonymous aggregate bump. No user or device identity is ever an argument.
create or replace function vaultis_bump_threat(p_day date, p_category text, p_delta integer)
returns void
language sql
security definer
set search_path = public
as $$
  insert into threat_counters (day, category, count)
  values (p_day, p_category, greatest(coalesce(p_delta, 1), 0))
  on conflict (day, category) do update set count = threat_counters.count + excluded.count;
$$;
revoke all on function vaultis_bump_threat(date, text, integer) from anon, authenticated;

notify pgrst, 'reload schema';
