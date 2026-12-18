import { requireUser } from '../_shared/auth.ts';
import { assertUsable, sanitizeChanges } from '../_shared/assistant.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { serverPreference, splitTunnelApps } from '../_shared/prefs.ts';
import { listServerRows } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';
import { object } from '../_shared/validate.ts';

/**
 * Persists the validated change set an assistant request produced.
 * Only the settings are stored — never the sentence that asked for them.
 */
export default async function assistantApply(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['changes'], 'assistant changes');

  const [servers, apps, preference] = await Promise.all([
    listServerRows(),
    splitTunnelApps(profile.id),
    serverPreference(profile.id),
  ]);
  const cityById = new Map(servers.map((server) => [server.id, server.city]));
  const labelById = new Map(apps.map((app) => [app.app_id, app.label]));

  const { changes, rejected } = sanitizeChanges(body.changes, {
    serverIds: new Set(servers.map((server) => server.id)),
    appIds: new Set(apps.map((app) => app.app_id)),
  });
  assertUsable(changes, rejected);

  const entry = changes.entryServerId ?? preference.entry_server_id;
  const exit = changes.exitServerId ?? preference.exit_server_id;
  const multiHop = changes.multiHop ?? preference.multi_hop;

  // Multi-hop needs two servers. If the request would collapse them into one,
  // pick the next server in the catalogue and say so in the applied list.
  let autoExit: { id: string; city: string } | null = null;
  if (multiHop && entry && exit && entry === exit) {
    const alternative = servers.find((server) => server.id !== entry);
    if (!alternative) {
      throw new ApiError('conflict', 'Multi-hop needs a second server, but none is available.');
    }
    autoExit = { id: alternative.id, city: alternative.city };
  }

  const applied: { field: string; label: string }[] = [];
  const prefPatch: Record<string, unknown> = {};
  const settingsPatch: Record<string, unknown> = {};

  if (autoExit) {
    prefPatch.exit_server_id = autoExit.id;
    applied.push({
      field: 'exitServerId',
      label: `Exit → ${autoExit.city} (picked so multi-hop uses two servers)`,
    });
  }

  if (changes.entryServerId) {
    prefPatch.entry_server_id = changes.entryServerId;
    applied.push({ field: 'entryServerId', label: `Server → ${cityById.get(changes.entryServerId) ?? changes.entryServerId}` });
  }
  if (changes.exitServerId && !autoExit) {
    prefPatch.exit_server_id = changes.exitServerId;
    applied.push({ field: 'exitServerId', label: `Exit → ${cityById.get(changes.exitServerId) ?? changes.exitServerId}` });
  }
  if (changes.multiHop !== undefined) {
    prefPatch.multi_hop = changes.multiHop;
    applied.push({ field: 'multiHop', label: `Multi-hop → ${changes.multiHop ? 'on' : 'off'}` });
  }
  if (changes.protocol) {
    prefPatch.protocol = changes.protocol;
    settingsPatch.protocol = changes.protocol;
    applied.push({ field: 'protocol', label: `Protocol → ${changes.protocol}` });
  }
  if (changes.killSwitch !== undefined) {
    settingsPatch.kill_switch = changes.killSwitch;
    applied.push({ field: 'killSwitch', label: `Kill switch → ${changes.killSwitch ? 'on' : 'off'}` });
  }
  if (changes.threatShield !== undefined) {
    settingsPatch.threat_shield = changes.threatShield;
    applied.push({ field: 'threatShield', label: `Threat Shield → ${changes.threatShield ? 'on' : 'off'}` });
  }
  if (changes.obfuscation !== undefined) {
    settingsPatch.obfuscation = changes.obfuscation;
    applied.push({ field: 'obfuscation', label: `Obfuscation → ${changes.obfuscation ? 'on' : 'off'}` });
  }

  if (Object.keys(prefPatch).length > 0) {
    prefPatch.updated_at = new Date().toISOString();
    await db.update('server_preferences', `profile_id=eq.${db.eq(profile.id)}`, prefPatch);
  }
  if (Object.keys(settingsPatch).length > 0) {
    settingsPatch.updated_at = new Date().toISOString();
    await db.update('device_settings', `profile_id=eq.${db.eq(profile.id)}`, settingsPatch);
  }

  if (changes.splitTunnelAppId && changes.splitTunnelThrough !== undefined) {
    await db.update(
      'split_tunnel_apps',
      `profile_id=eq.${db.eq(profile.id)}&app_id=eq.${db.eq(changes.splitTunnelAppId)}`,
      { through_vpn: changes.splitTunnelThrough },
    );
    const name = labelById.get(changes.splitTunnelAppId) ?? changes.splitTunnelAppId;
    applied.push({
      field: 'splitTunnel',
      label: `Split tunnel → ${name} ${changes.splitTunnelThrough ? 'through' : 'outside'} VPN`,
    });
  }

  await db.insert(
    'assistant_changes',
    applied.map((item) => ({ profile_id: profile.id, field: item.field, value: item.label })),
  );

  return { applied };
}
