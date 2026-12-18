#!/usr/bin/env node
/**
 * Vaultis node agent.
 *
 * Runs on a VPN node next to a real WireGuard interface. It is the only thing
 * the control plane is allowed to believe: a peer counts as confirmed only when
 * `wg` on this host lists it, and a tunnel counts as up only when `wg` reports a
 * handshake.
 *
 * Endpoints (all require `Authorization: Bearer $NODE_AGENT_TOKEN`):
 *   GET    /health         interface, node public key, listen port, egress IP, DNS
 *   GET    /peers          every peer with its latest handshake and byte counts
 *   POST   /peers          add a peer: { publicKey, allowedIp }
 *   DELETE /peers/:key     remove a peer
 *   GET    /dns/stats      the node's ad/tracker blocker: blocklist, blocked queries
 *
 * The interface itself (keys, address, NAT) and the DNS blocker are set up by
 * the container entrypoint before this process starts.
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createSocket } from 'node:dgram';

const IFACE = process.env.NODE_INTERFACE || 'wg0';
const AGENT_PORT = Number(process.env.NODE_AGENT_PORT || 51821);
const TOKEN = process.env.NODE_AGENT_TOKEN || '';
const KEEPALIVE = Number(process.env.NODE_PEER_KEEPALIVE || 25);
const PEER_CAPACITY = Number(process.env.NODE_PEER_CAPACITY || 250);
const CITY = process.env.NODE_CITY || null;
/** Address inside the tunnel where the node's DNS blocker answers, if installed. */
const DNS_ADDR = process.env.NODE_DNS_ADDR || '';
const DNS_LOG = process.env.NODE_DNS_LOG || '/var/log/vaultis-dns.log';
const DNS_BLOCKLIST = process.env.NODE_DNS_BLOCKLIST || '/etc/vaultis/dns-blocklist.txt';
const DNS_LOG_TAIL = 512 * 1024;

let egressIp = null;
/** Where this node really is, as its own egress address geolocates. */
let egressCity = null;

function run(args) {
  return new Promise((resolve, reject) => {
    execFile('wg', args, { timeout: 5000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

function isKey(value) {
  return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function isIpv4(value) {
  return typeof value === 'string' && /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(value);
}

/** `wg show <iface> dump`: interface line first, then one line per peer. */
async function dump() {
  const text = await run(['show', IFACE, 'dump']);
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  const head = (lines.shift() || '').split('\t');
  const peers = lines.map((line) => {
    const [publicKey, presharedKey, endpoint, allowedIps, handshake, rx, tx, keepalive] = line.split('\t');
    return {
      publicKey,
      endpoint: endpoint === '(none)' ? null : endpoint,
      allowedIps: allowedIps ? allowedIps.split(',').filter(Boolean) : [],
      latestHandshakeSec: Number(handshake) || 0,
      rxBytes: Number(rx) || 0,
      txBytes: Number(tx) || 0,
      persistentKeepalive: Number(keepalive) || 0,
      presharedKey: presharedKey === '(none)' ? null : presharedKey,
    };
  });
  return {
    privateKey: head[0],
    publicKey: head[1] ?? null,
    listenPort: Number(head[2]) || 0,
    peers,
  };
}

async function refreshEgressIp() {
  try {
    const response = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(4000) });
    const text = (await response.text()).trim();
    if (response.ok && isIpv4(text)) {
      const changed = text !== egressIp;
      egressIp = text;
      if (changed) await refreshEgressCity(text);
    }
  } catch {
    // No outbound lookup from this node: leave the last known value in place.
  }
}

/**
 * The node's own location, looked up from the address it actually egresses as.
 * A configured city is a label; this is where traffic really appears to come
 * from, so the screen can name the right place.
 */
async function refreshEgressCity(ip) {
  try {
    const response = await fetch(`http://ip-api.com/json/${ip}?fields=status,city,country`, {
      signal: AbortSignal.timeout(4000),
    });
    const body = await response.json();
    if (body?.status === 'success' && body.city) egressCity = String(body.city);
  } catch {
    // No geolocation service reachable: fall back to the configured city.
  }
}

/** How many domains the node's blocklist carries (0 when it is not installed). */
async function blocklistSize() {
  try {
    const text = await readFile(DNS_BLOCKLIST, 'utf8');
    return text.split('\n').filter((line) => {
      const trimmed = line.trim();
      return trimmed.length > 0 && !trimmed.startsWith('#');
    }).length;
  } catch {
    return 0;
  }
}

/**
 * Blocked answers dnsmasq wrote to its query log, newest last. Each blocked
 * query is logged as `config <domain> is 0.0.0.0`, which is exactly the answer
 * a connected device received.
 */
async function blockedQueries() {
  let raw = '';
  try {
    const text = await readFile(DNS_LOG, 'utf8');
    raw = text.length > DNS_LOG_TAIL ? text.slice(-DNS_LOG_TAIL) : text;
  } catch {
    return { total: 0, top: [] };
  }
  const counts = new Map();
  let total = 0;
  for (const line of raw.split('\n')) {
    const match = line.match(/\bconfig (\S+) is (?:0\.0\.0\.0|::)\s*$/);
    if (!match) continue;
    total += 1;
    counts.set(match[1], (counts.get(match[1]) || 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([domain, count]) => ({ domain, count }));
  return { total, top };
}

/** One A query packet, enough to time the node's own resolver. */
function dnsQuery(domain) {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(Math.floor(Math.random() * 65535), 0);
  header.writeUInt16BE(0x0100, 2);
  header.writeUInt16BE(1, 4);
  const labels = domain
    .split('.')
    .filter(Boolean)
    .map((label) => {
      const bytes = Buffer.from(label, 'ascii');
      return Buffer.concat([Buffer.from([bytes.length]), bytes]);
    });
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]);
}

/** Real round trip of a DNS answer from this node, in milliseconds. */
function dnsLatency() {
  if (!DNS_ADDR) return Promise.resolve(null);
  const socket = createSocket('udp4');
  const started = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 2000);
    socket.on('message', () => {
      clearTimeout(timer);
      finish(Date.now() - started);
    });
    socket.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    socket.send(dnsQuery('example.com'), 53, DNS_ADDR);
  });
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4096) reject(new Error('body too large'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://node');
  const authorized = TOKEN.length > 0 && req.headers.authorization === `Bearer ${TOKEN}`;
  if (!authorized) return json(res, 401, { ok: false, error: 'unauthorized' });

  if (req.method === 'GET' && url.pathname === '/health') {
    const state = await dump();
    return json(res, 200, {
      ok: true,
      interface: IFACE,
      publicKey: state.publicKey,
      listenPort: state.listenPort,
      egressIp,
      city: egressCity ?? CITY,
      peers: state.peers.length,
      capacity: PEER_CAPACITY,
      dns: DNS_ADDR ? { address: DNS_ADDR, blocklist: await blocklistSize() } : null,
    });
  }

  if (req.method === 'GET' && url.pathname === '/dns/stats') {
    const [blocklist, blocked, latencyMs] = await Promise.all([blocklistSize(), blockedQueries(), dnsLatency()]);
    return json(res, 200, {
      ok: true,
      enabled: Boolean(DNS_ADDR),
      address: DNS_ADDR || null,
      city: egressCity ?? CITY,
      blocklist,
      blockedQueries: blocked.total,
      topBlocked: blocked.top,
      latencyMs,
    });
  }

  if (req.method === 'GET' && url.pathname === '/peers') {
    const state = await dump();
    return json(res, 200, { ok: true, publicKey: state.publicKey, egressIp, peers: state.peers });
  }

  if (req.method === 'POST' && url.pathname === '/peers') {
    const body = await readBody(req);
    if (!isKey(body.publicKey)) return json(res, 400, { ok: false, error: 'publicKey must be a base64 WireGuard key' });
    if (!isIpv4(body.allowedIp)) return json(res, 400, { ok: false, error: 'allowedIp must be an IPv4 address' });
    await run(['set', IFACE, 'peer', body.publicKey, 'allowed-ips', `${body.allowedIp}/32`, 'persistent-keepalive', String(KEEPALIVE)]);
    const state = await dump();
    const peer = state.peers.find((entry) => entry.publicKey === body.publicKey);
    if (!peer) return json(res, 502, { ok: false, error: 'peer did not appear on the interface' });
    return json(res, 201, { ok: true, publicKey: state.publicKey, egressIp, peer });
  }

  if (req.method === 'DELETE' && url.pathname.startsWith('/peers/')) {
    const key = decodeURIComponent(url.pathname.slice('/peers/'.length));
    if (!isKey(key)) return json(res, 400, { ok: false, error: 'publicKey must be a base64 WireGuard key' });
    try {
      await run(['set', IFACE, 'peer', key, 'remove']);
    } catch (error) {
      // Removing a peer that is already gone is the desired end state.
      if (!String(error.message).includes('Unable to modify interface')) throw error;
    }
    const state = await dump();
    return json(res, 200, { ok: true, present: state.peers.some((entry) => entry.publicKey === key) });
  }

  return json(res, 404, { ok: false, error: 'not found' });
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => json(res, 500, { ok: false, error: error.message }));
});

await refreshEgressIp();
setInterval(refreshEgressIp, 5 * 60 * 1000).unref();

server.listen(AGENT_PORT, '0.0.0.0', () => {
  console.log(`vaultis node agent: ${IFACE} on :${AGENT_PORT}`);
});
