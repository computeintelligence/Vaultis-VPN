-- Live nodes: each server row may name the agent that runs its WireGuard
-- interface. Rows without one are served by NODE_AGENT_URL.
alter table servers add column if not exists agent_url text;
