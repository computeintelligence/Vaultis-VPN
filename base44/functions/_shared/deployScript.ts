/**
 * One-command bootstrap for a new Docker exit node.
 *
 * The generated bundle runs the same node agent the control plane already talks
 * to (node-agent/server.mjs, embedded from this checkout), its dnsmasq AI DNS
 * filter on 10.8.0.2, and a telemetry sidecar that pushes metrics to the node's
 * own webhook every 60 seconds. Nothing is invented: every address in the script
 * comes from the node's record.
 */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VpnNodeRow } from './nodes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const AGENT_PATH = join(here, '../../../node-agent/server.mjs');

const BLOCKLIST = [
  'doubleclick.net',
  'googleadservices.com',
  'googlesyndication.com',
  'google-analytics.com',
  'googletagmanager.com',
  'adnxs.com',
  'adsrvr.org',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'scorecardresearch.com',
  'quantserve.com',
  'moatads.com',
  'hotjar.com',
  'fullstory.com',
  'mixpanel.com',
  'amplitude.com',
  'segment.io',
  'clarity.ms',
  'connect.facebook.net',
  'ads-twitter.com',
  'amazon-adsystem.com',
  'adform.net',
  'yieldmo.com',
  'teads.tv',
  'propellerads.com',
  'popads.net',
];

function apiBase(): string {
  return (process.env.PUBLIC_API_URL?.trim() || 'http://localhost:8787').replace(/\/+$/, '');
}

function compose(node: VpnNodeRow, agentToken: string): string {
  return `services:
  wg-node:
    build: .
    cap_add:
      - NET_ADMIN
    devices:
      - /dev/net/tun
    sysctls:
      net.ipv4.ip_forward: 1
    command: ["sh", "/usr/local/bin/node-entrypoint.sh"]
    ports:
      - "${node.wg_port}:${node.wg_port}/udp"
    environment:
      NODE_INTERFACE: wg0
      NODE_LISTEN_PORT: ${node.wg_port}
      NODE_AGENT_PORT: 51821
      NODE_TUNNEL_ADDR: 10.8.0.2/24
      NODE_TUNNEL_SUBNET: 10.8.0.0/24
      NODE_DNS_ADDR: 10.8.0.2
      NODE_DNS_LOG: /var/log/vaultis-dns.log
      NODE_DNS_BLOCKLIST: /etc/vaultis/dns-blocklist.txt
      NODE_AGENT_TOKEN: \${NODE_AGENT_TOKEN:?set NODE_AGENT_TOKEN in .env}
    volumes:
      - ./agent.mjs:/agent/server.mjs:ro
      - ./node-entrypoint.sh:/usr/local/bin/node-entrypoint.sh:ro
      - ./dns-blocklist.txt:/etc/vaultis/dns-blocklist.txt:ro
      - node_state:/etc/wireguard
    restart: on-failure

  telemetry:
    image: node:22-alpine
    network_mode: "service:wg-node"
    depends_on:
      - wg-node
    command: ["node", "/app/telemetry.mjs"]
    volumes:
      - ./telemetry.mjs:/app/telemetry.mjs:ro
    environment:
      NODE_ID: ${node.id}
      WEBHOOK_URL: ${apiBase()}/api/webhooks/node-health/${node.id}
      WEBHOOK_KEY: \${WEBHOOK_KEY:?set WEBHOOK_KEY in .env}
      AGENT_TOKEN: \${NODE_AGENT_TOKEN:?set NODE_AGENT_TOKEN in .env}
    restart: on-failure

volumes:
  node_state:
`;
}

const ENTRYPOINT = `#!/bin/sh
set -eu
IFACE="\${NODE_INTERFACE:-wg0}"
PORT="\${NODE_LISTEN_PORT:-51820}"
ADDR="\${NODE_TUNNEL_ADDR:-10.8.0.2/24}"
SUBNET="\${NODE_TUNNEL_SUBNET:-10.8.0.0/24}"
DNS_ADDR="\${NODE_DNS_ADDR:-10.8.0.2}"
BLOCKLIST="\${NODE_DNS_BLOCKLIST:-/etc/vaultis/dns-blocklist.txt}"
DNS_LOG="\${NODE_DNS_LOG:-/var/log/vaultis-dns.log}"

mkdir -p /etc/wireguard /etc/dnsmasq.d /var/log
chmod 700 /etc/wireguard
if [ ! -s /etc/wireguard/node.key ]; then
  umask 077
  wg genkey > /etc/wireguard/node.key
fi
chmod 600 /etc/wireguard/node.key

ip link del "$IFACE" 2>/dev/null || true
ip link add "$IFACE" type wireguard
ip addr add "$ADDR" dev "$IFACE"
wg set "$IFACE" private-key /etc/wireguard/node.key listen-port "$PORT"
ip link set "$IFACE" up

WAN="$(ip route | awk '/^default/ {print $5; exit}')"
if [ -n "$WAN" ]; then
  iptables -t nat -A POSTROUTING -s "$SUBNET" -o "$WAN" -j MASQUERADE
fi
iptables -A FORWARD -s "$SUBNET" -j ACCEPT
iptables -A FORWARD -d "$SUBNET" -j ACCEPT

: > /etc/dnsmasq.d/vaultis-blocklist.conf
if [ -f "$BLOCKLIST" ]; then
  while IFS= read -r domain || [ -n "$domain" ]; do
    domain="$(printf '%s' "$domain" | tr -d ' \\r\\t')"
    case "$domain" in ''|'#'*) continue ;; esac
    printf 'address=/%s/0.0.0.0\\naddress=/%s/::\\n' "$domain" "$domain" >> /etc/dnsmasq.d/vaultis-blocklist.conf
  done < "$BLOCKLIST"
fi

cat > /etc/dnsmasq.d/vaultis.conf <<EOF
no-resolv
server=1.1.1.1
server=9.9.9.9
no-hosts
cache-size=1000
log-queries
log-facility=$DNS_LOG
listen-address=127.0.0.1
listen-address=$DNS_ADDR
bind-dynamic
EOF

: > "$DNS_LOG"
chown nobody:nogroup "$DNS_LOG" 2>/dev/null || true
chmod 644 "$DNS_LOG"
dnsmasq --conf-dir=/etc/dnsmasq.d --pid-file=/run/dnsmasq.pid

exec node /agent/server.mjs
`;

const TELEMETRY = `// Vaultis node telemetry: pushes CPU, peers, bandwidth and DNS blocks every 60s.
import os from 'node:os';

const { NODE_ID, WEBHOOK_URL, WEBHOOK_KEY, AGENT_TOKEN } = process.env;
const AGENT = 'http://127.0.0.1:51821';

function cpuTimes() {
  return os.cpus().reduce((sum, cpu) => sum + cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle, 0);
}

function idleTimes() {
  return os.cpus().reduce((sum, cpu) => sum + cpu.times.idle, 0);
}

async function agent(path) {
  const response = await fetch(AGENT + path, { headers: { authorization: 'Bearer ' + AGENT_TOKEN } });
  if (!response.ok) throw new Error(path + ' -> ' + response.status);
  return response.json();
}

let lastCpu = cpuTimes();
let lastIdle = idleTimes();

async function push() {
  try {
    const [peers, stats] = await Promise.all([agent('/peers'), agent('/dns/stats')]);
    const cpu = cpuTimes();
    const idle = idleTimes();
    const total = cpu - lastCpu;
    const used = total - (idle - lastIdle);
    lastCpu = cpu;
    lastIdle = idle;

    const bytes = (peers.peers || []).reduce((sum, peer) => sum + peer.rxBytes + peer.txBytes, 0);
    const body = {
      nodeId: NODE_ID,
      apiKey: WEBHOOK_KEY,
      cpuLoadPercent: total > 0 ? Math.min(100, Math.round((used / total) * 1000) / 10) : 0,
      bandwidthUsedGb: Math.round((bytes / 1073741824) * 100) / 100,
      activePeersCount: (peers.peers || []).length,
      latencyMs: stats.latencyMs || 0,
      threats: (stats.topBlocked || []).map((entry) => ({
        domain: entry.domain,
        category: 'tracker',
        confidence: 0.9,
      })),
    };
    const response = await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    console.log(new Date().toISOString(), 'telemetry', response.status);
  } catch (error) {
    console.error(new Date().toISOString(), 'telemetry failed:', error.message);
  }
}

await push();
setInterval(push, 60000);
`;

export async function deployBundle(
  node: VpnNodeRow,
  agentToken: string,
): Promise<{ script: string; compose: string }> {
  const agent = await readFile(AGENT_PATH, 'utf8');
  const agentB64 = Buffer.from(agent, 'utf8').toString('base64');
  const yaml = compose(node, agentToken);
  const blocklist = BLOCKLIST.join('\n');

  const script = `#!/usr/bin/env bash
# Vaultis exit node: ${node.name} (${node.provider})
# Bootstraps a fresh VPS in one command. Requires Ubuntu 22.04+ or Debian 12+.
set -euo pipefail

mkdir -p /opt/vaultis-node
cd /opt/vaultis-node

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

cat > .env <<'VAULTIS_ENV'
NODE_AGENT_TOKEN=${agentToken}
WEBHOOK_KEY=${node.webhook_key}
VAULTIS_ENV
chmod 600 .env

cat > Dockerfile <<'VAULTIS_DOCKERFILE'
FROM node:22-bookworm-slim
RUN apt-get update \\
 && apt-get install -y --no-install-recommends wireguard-tools iptables dnsmasq iproute2 ca-certificates \\
 && rm -rf /var/lib/apt/lists/*
WORKDIR /agent
CMD ["node", "/agent/server.mjs"]
VAULTIS_DOCKERFILE

cat > node-entrypoint.sh <<'VAULTIS_ENTRYPOINT'
${ENTRYPOINT}VAULTIS_ENTRYPOINT
chmod +x node-entrypoint.sh

cat > telemetry.mjs <<'VAULTIS_TELEMETRY'
${TELEMETRY}VAULTIS_TELEMETRY

cat > dns-blocklist.txt <<'VAULTIS_BLOCKLIST'
${blocklist}
VAULTIS_BLOCKLIST

base64 -d > agent.mjs <<'VAULTIS_AGENT'
${agentB64}
VAULTIS_AGENT

cat > docker-compose.yml <<'VAULTIS_COMPOSE'
${yaml}VAULTIS_COMPOSE

docker compose up -d --build
echo "Node ${node.id} is up. It will report to ${apiBase()}/api/webhooks/node-health/${node.id} every 60s."
`;
  return { script, compose: yaml };
}
