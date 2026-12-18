import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { deviceSettings, serverPreference } from '../_shared/prefs.ts';
import { findServerRow, RECOMMENDATIONS, toView } from '../_shared/servers.ts';
import * as db from '../_shared/supabase.ts';

type DeviceRow = { id: string; name: string; platform: string; provision_status: string; assigned_ip: string };

export default async function getOverview(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);

  const [settings, preference, devices, subscription] = await Promise.all([
    deviceSettings(profile.id),
    serverPreference(profile.id),
    db.select<DeviceRow>(
      'devices',
      `profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=id,name,platform,provision_status,assigned_ip&order=created_at.asc`,
    ),
    db.selectOne<{ plan_code: string; status: string; renews_at: string | null }>(
      'subscriptions',
      `profile_id=eq.${db.eq(profile.id)}&select=plan_code,status,renews_at&order=started_at.desc&limit=1`,
    ),
  ]);

  const entryId = preference.entry_server_id ?? RECOMMENDATIONS[preference.activity] ?? 'fra-1';
  const exitId = preference.exit_server_id ?? 'lon-1';
  const [entry, exit] = await Promise.all([findServerRow(entryId), findServerRow(exitId)]);

  return {
    profile: {
      displayName: profile.display_name,
      username: profile.username,
      role: profile.role,
      planCode: subscription?.plan_code ?? profile.plan_code,
      trialEndsAt: profile.trial_ends_at,
    },
    settings: {
      protocol: settings.protocol,
      killSwitch: settings.kill_switch,
      threatShield: settings.threat_shield,
      obfuscation: settings.obfuscation,
    },
    route: {
      entry: toView(entry),
      exit: toView(exit),
      multiHop: preference.multi_hop,
      activity: preference.activity,
      protocol: preference.protocol,
    },
    devices: {
      total: devices.length,
      provisioned: devices.filter((device) => device.provision_status === 'provisioned').length,
      simulated: devices.every((device) => device.provision_status !== 'provisioned'),
    },
    simulated: isSimulated(),
  };
}
