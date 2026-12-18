/**
 * Real WireGuard key and config generation. Keys are genuine X25519 keypairs in
 * the base64 form wg-quick expects, so the exported file can be imported into
 * the official WireGuard app as-is.
 */
import { generateKeyPairSync, randomInt } from 'node:crypto';

export type Keypair = { publicKey: string; privateKey: string };

export function generateKeypair(): Keypair {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const rawPublic = publicKey.export({ type: 'spki', format: 'der' }).subarray(12);
  const rawPrivate = privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(16);
  return {
    publicKey: rawPublic.toString('base64'),
    privateKey: rawPrivate.toString('base64'),
  };
}

export function randomTunnelIp(): string {
  return `10.66.${randomInt(1, 255)}.${randomInt(2, 255)}`;
}

export type ConfigInput = {
  privateKey: string;
  address: string;
  publicKey: string;
  endpointHost: string;
  endpointPort: number;
  dns?: string[];
  allowedIps?: string[];
};

export function buildConfig(input: ConfigInput): string {
  const dns = input.dns ?? ['1.1.1.1', '1.0.0.1'];
  const allowedIps = input.allowedIps ?? ['0.0.0.0/0', '::/0'];
  return [
    '[Interface]',
    `PrivateKey = ${input.privateKey}`,
    `Address = ${input.address}/32`,
    `DNS = ${dns.join(', ')}`,
    '',
    '[Peer]',
    `PublicKey = ${input.publicKey}`,
    `Endpoint = ${input.endpointHost}:${input.endpointPort}`,
    `AllowedIPs = ${allowedIps.join(', ')}`,
    'PersistentKeepalive = 25',
    '',
  ].join('\n');
}

/** File name the user will see when the config is downloaded. */
export function configFileName(deviceName: string): string {
  const safe = deviceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vaultis';
  return `${safe}.conf`;
}
