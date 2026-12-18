/**
 * Per-profile preference rows. Every screen reads the same rows, so a first read
 * creates the defaults instead of showing an empty state that is not really empty.
 */
import * as db from './supabase.ts';

export type ServerPreference = {
  profile_id: string;
  entry_server_id: string | null;
  exit_server_id: string | null;
  multi_hop: boolean;
  activity: 'Browsing' | '4K streaming' | 'Gaming';
  protocol: 'WireGuard' | 'OpenVPN' | 'Shadowsocks';
  updated_at: string;
};

export type DeviceSettings = {
  profile_id: string;
  kill_switch: boolean;
  threat_shield: boolean;
  obfuscation: boolean;
  protocol: 'WireGuard' | 'OpenVPN' | 'Shadowsocks';
  split_tunnel_mode: 'exclude' | 'include';
  updated_at: string;
};

export type SplitTunnelApp = {
  profile_id: string;
  app_id: string;
  label: string;
  color: string;
  glyph: string;
  through_vpn: boolean;
};

export const DEFAULT_APPS: Omit<SplitTunnelApp, 'profile_id'>[] = [
  { app_id: 'netflix', label: 'Netflix', color: '#e50914', glyph: 'N', through_vpn: true },
  { app_id: 'youtube', label: 'YouTube', color: '#f00', glyph: '▶', through_vpn: true },
  { app_id: 'banking', label: 'Banking', color: '#2a9d8f', glyph: '$', through_vpn: false },
  { app_id: 'unsplash', label: 'Unsplash', color: '#222', glyph: 'U', through_vpn: true },
  { app_id: 'waze', label: 'Waze', color: '#3cf', glyph: 'W', through_vpn: true },
  { app_id: 'browser', label: 'Browser', color: '#1d5fd1', glyph: 'B', through_vpn: true },
];

/**
 * Two requests can arrive together for a profile that has no rows yet (a first
 * page load does exactly that), so a lost insert race must read the winner
 * instead of failing the screen with a conflict.
 */
async function readOrCreate<T>(read: () => Promise<T | null>, create: () => Promise<T>): Promise<T> {
  const existing = await read();
  if (existing) return existing;
  try {
    return await create();
  } catch (error) {
    const raced = await read();
    if (raced) return raced;
    throw error;
  }
}

export async function serverPreference(profileId: string): Promise<ServerPreference> {
  return readOrCreate(
    () => db.selectOne<ServerPreference>('server_preferences', `profile_id=eq.${db.eq(profileId)}&select=*`),
    async () => {
      const [created] = await db.insert<ServerPreference>('server_preferences', {
        profile_id: profileId,
        entry_server_id: 'fra-1',
        exit_server_id: 'lon-1',
      });
      return created;
    },
  );
}

export async function deviceSettings(profileId: string): Promise<DeviceSettings> {
  return readOrCreate(
    () => db.selectOne<DeviceSettings>('device_settings', `profile_id=eq.${db.eq(profileId)}&select=*`),
    async () => {
      const [created] = await db.insert<DeviceSettings>('device_settings', { profile_id: profileId });
      return created;
    },
  );
}

export async function splitTunnelApps(profileId: string): Promise<SplitTunnelApp[]> {
  const read = () =>
    db.select<SplitTunnelApp>(
      'split_tunnel_apps',
      `profile_id=eq.${db.eq(profileId)}&select=*&order=app_id.asc`,
    );
  const rows = await read();
  if (rows.length > 0) return rows;
  try {
    const created = await db.insert<SplitTunnelApp>(
      'split_tunnel_apps',
      DEFAULT_APPS.map((app) => ({ ...app, profile_id: profileId })),
    );
    return created.sort((a, b) => a.app_id.localeCompare(b.app_id));
  } catch (error) {
    const raced = await read();
    if (raced.length > 0) return raced;
    throw error;
  }
}
