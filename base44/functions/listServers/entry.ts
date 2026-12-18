import { requireUser } from '../_shared/auth.ts';
import type { Ctx } from '../_shared/context.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { serverPreference } from '../_shared/prefs.ts';
import { listNodes, toNodeView } from '../_shared/nodes.ts';
import { listServerRows, RECOMMENDATIONS, toView } from '../_shared/servers.ts';
import { object, oneOf } from '../_shared/validate.ts';

const ACTIVITIES = ['Browsing', '4K streaming', 'Gaming'] as const;

export default async function listServers(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body ?? {}, ['activity'], 'server list request');
  const activity = body.activity === undefined
    ? (await serverPreference(profile.id)).activity
    : oneOf(body.activity, 'activity', ACTIVITIES);

  const [rows, preference, nodeRows] = await Promise.all([
    listServerRows(),
    serverPreference(profile.id),
    listNodes(),
  ]);
  const recommendedId = RECOMMENDATIONS[activity] ?? rows[0]?.id ?? 'fra-1';

  return {
    servers: rows.map(toView),
    /** The real exit nodes a device can be issued from, secrets stripped. */
    nodes: nodeRows.map(toNodeView),
    recommended: rows.find((row) => row.id === recommendedId)?.city ?? 'Frankfurt',
    recommendedId,
    activity,
    preference: {
      entryServerId: preference.entry_server_id,
      exitServerId: preference.exit_server_id,
      multiHop: preference.multi_hop,
      protocol: preference.protocol,
    },
    simulated: isSimulated(),
  };
}
