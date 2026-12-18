import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { deviceSettings } from '../_shared/prefs.ts';

export default async function getSettings(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const settings = await deviceSettings(profile.id);

  return {
    protocol: settings.protocol,
    killSwitch: settings.kill_switch,
    threatShield: settings.threat_shield,
    obfuscation: settings.obfuscation,
    splitTunnelMode: settings.split_tunnel_mode,
    simulated: isSimulated(),
  };
}
