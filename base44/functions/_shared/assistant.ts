/**
 * The only shapes an assistant request may turn into. Everything the model says
 * is filtered through this allowlist, so a hallucinated field can never reach
 * the database. The text itself is never stored.
 */
import { ApiError } from './errors.ts';

export type Change = {
  entryServerId?: string;
  exitServerId?: string;
  multiHop?: boolean;
  killSwitch?: boolean;
  threatShield?: boolean;
  obfuscation?: boolean;
  protocol?: 'WireGuard' | 'OpenVPN' | 'Shadowsocks';
  splitTunnelAppId?: string;
  splitTunnelThrough?: boolean;
};

export const CHANGE_KEYS = [
  'entryServerId',
  'exitServerId',
  'multiHop',
  'killSwitch',
  'threatShield',
  'obfuscation',
  'protocol',
  'splitTunnelAppId',
  'splitTunnelThrough',
] as const;

const PROTOCOLS = ['WireGuard', 'OpenVPN', 'Shadowsocks'] as const;

export type SanitizeContext = { serverIds: Set<string>; appIds: Set<string> };

/** Returns the valid subset plus the keys that were dropped. */
export function sanitizeChanges(raw: unknown, ctx: SanitizeContext): { changes: Change; rejected: string[] } {
  const changes: Change = {};
  const rejected: string[] = [];

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { changes, rejected: ['changes'] };
  }

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(CHANGE_KEYS as readonly string[]).includes(key)) {
      rejected.push(key);
      continue;
    }
    switch (key) {
      case 'entryServerId':
      case 'exitServerId':
        if (typeof value === 'string' && ctx.serverIds.has(value)) changes[key] = value;
        else rejected.push(key);
        break;
      case 'protocol':
        if (typeof value === 'string' && (PROTOCOLS as readonly string[]).includes(value)) {
          changes.protocol = value as Change['protocol'];
        } else rejected.push(key);
        break;
      case 'splitTunnelAppId':
        if (typeof value === 'string' && ctx.appIds.has(value)) changes.splitTunnelAppId = value;
        else rejected.push(key);
        break;
      case 'splitTunnelThrough':
        if (typeof value === 'boolean') changes.splitTunnelThrough = value;
        else rejected.push(key);
        break;
      default:
        if (typeof value === 'boolean') changes[key as 'multiHop'] = value;
        else rejected.push(key);
    }
  }

  return { changes, rejected };
}

export function assertUsable(changes: Change, rejected: string[]): void {
  if (rejected.length > 0) {
    throw new ApiError('invalid_input', `These changes are not allowed: ${rejected.join(', ')}.`);
  }
  if (Object.keys(changes).length === 0) {
    throw new ApiError('invalid_input', 'There is nothing to apply.');
  }
  if (changes.splitTunnelAppId && changes.splitTunnelThrough === undefined) {
    throw new ApiError('invalid_input', 'Say whether that app should go through the VPN.', 'splitTunnelThrough');
  }
  if (changes.splitTunnelThrough !== undefined && !changes.splitTunnelAppId) {
    throw new ApiError('invalid_input', 'Pick which app the split tunnel change applies to.', 'splitTunnelAppId');
  }
}
