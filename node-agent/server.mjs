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
 *   GET    /health         interface, node public key, listen port, egress IP
 *   GET    /peers          every peer with its latest handshake and byte counts
 *   POST   /peers          add a peer: { publicKey, allowedIp }
 *   DELETE /peers/:key     remove a peer
 *
 * The interface itself (keys, address, NAT) is set up by the container
 * entrypoint before this process starts.
 */
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';

const IFACE = process.env.NODE_INTERFACE || 'wg0';
const AGENT_PORT = Number(process.env.NODE_AGENT_PORT || 51821);
const TOKEN = process.env.NODE_AGENT_TOKEN || '';
const KEEPALIVE = Number(process.env.NODE_PEER_KEEPALIVE || 25);
const PEER_CAPACITY = Number(process.env.NODE_PEER_CAPACITY || 250);
const CITY = process.env.NODE_CITY || null;

let egressIp = null;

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
    if (response.ok && isIpv4(text)) egressIp = text;
  } catch {
    // No outbound lookup from this node: leave the last known value in place.
  }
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
      city: CITY,
      peers: state.peers.length,
      capacity: PEER_CAPACITY,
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
