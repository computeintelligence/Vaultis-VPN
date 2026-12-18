import { requireUser } from '../_shared/auth.ts';
import { runChat, assistantModel, isConfigured, parseJsonObject } from '../_shared/cfAi.ts';
import type { Ctx } from '../_shared/context.ts';
import { ApiError } from '../_shared/errors.ts';
import { reissueDevice } from '../_shared/issue.ts';
import {
  listNodes,
  nodesInRegion,
  rankNodes,
  toNodeView,
  USE_CASES,
  type UseCase,
  type VpnNodeRow,
} from '../_shared/nodes.ts';
import { isSimulated } from '../_shared/nodeAgent.ts';
import { qrDataUrl } from '../_shared/qr.ts';
import * as db from '../_shared/supabase.ts';
import { object, str, uuid } from '../_shared/validate.ts';

type DeviceRow = {
  id: string;
  name: string;
  assigned_ip: string;
  public_key: string;
  server_id: string | null;
  vpn_node_id: string | null;
  ai_dns_shield_enabled: boolean;
  split_tunnel_rules: string[] | null;
};

type Intent = {
  useCase: UseCase;
  region: string | null;
  aiDnsShield: boolean | null;
  excludeDomains: string[];
  excludeCidrs: string[];
};

const REGIONS = ['Africa', 'Europe', 'Americas', 'Asia Pacific'];
const DOMAIN_RE = /\b([a-z0-9-]+\.)+[a-z]{2,}\b/gi;
const CIDR_RE = /\b\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}\b/g;

/** Keyword fallback so the feature still works when the model is unavailable. */
function heuristic(prompt: string): Intent {
  const text = prompt.toLowerCase();
  const useCase: UseCase = /stream|4k|video|movie/.test(text)
    ? '4K Streaming'
    : /game|ping|latency|fps/.test(text)
      ? 'Low-Ping Gaming'
      : /censor|stealth|obfuscat|restrict/.test(text)
        ? 'Strict Censorship Bypass'
        : 'General Privacy';
  const region =
    REGIONS.find((name) => text.includes(name.toLowerCase())) ??
    (/europe|german|uk|london|frankfurt|madrid/.test(text) ? 'Europe' : null) ??
    (/africa|johannesburg|lagos|nairobi/.test(text) ? 'Africa' : null) ??
    (/america|us |usa|new york/.test(text) ? 'Americas' : null) ??
    (/asia|australia|sydney|singapore|tokyo/.test(text) ? 'Asia Pacific' : null);

  const excludeDomains = [...new Set((prompt.match(DOMAIN_RE) ?? []).map((value) => value.toLowerCase()))].slice(0, 10);
  const excludeCidrs = [...new Set(prompt.match(CIDR_RE) ?? [])].slice(0, 10);

  return {
    useCase,
    region,
    aiDnsShield: /block|phishing|tracker|shield|malware/.test(text) ? true : null,
    excludeDomains,
    excludeCidrs,
  };
}

function asIntent(value: Record<string, unknown> | null): Intent | null {
  if (!value) return null;
  const useCase = USE_CASES.includes(value.useCase as UseCase) ? (value.useCase as UseCase) : null;
  if (!useCase) return null;
  const region = typeof value.region === 'string' && REGIONS.includes(value.region) ? value.region : null;
  const aiDnsShield = typeof value.aiDnsShield === 'boolean' ? value.aiDnsShield : null;
  const list = (input: unknown): string[] =>
    Array.isArray(input)
      ? input
          .filter((entry): entry is string => typeof entry === 'string')
          .map((entry) => entry.trim().toLowerCase())
          .filter((entry) => entry.length > 0 && entry.length <= 253)
          .slice(0, 10)
      : [];
  return { useCase, region, aiDnsShield, excludeDomains: list(value.excludeDomains), excludeCidrs: list(value.excludeCidrs) };
}

async function parseIntent(prompt: string): Promise<{ intent: Intent; source: 'ai' | 'rules' }> {
  if (isConfigured()) {
    try {
      const answer = await runChat(
        assistantModel(),
        [
          {
            role: 'system',
            content:
              'You convert a VPN user request into JSON. Reply with JSON only, no prose. ' +
              'Keys: useCase (one of General Privacy, 4K Streaming, Low-Ping Gaming, Strict Censorship Bypass), ' +
              'region (one of Africa, Europe, Americas, Asia Pacific, or null), ' +
              'aiDnsShield (true, false, or null), excludeDomains (list of domains, empty when none), ' +
              'excludeCidrs (list of IPv4 CIDR ranges, empty when none). ' +
              'Only use values the user actually asked for: never invent a domain or a range.',
          },
          { role: 'user', content: prompt },
        ],
        { maxTokens: 220, temperature: 0 },
      );
      const parsed = asIntent(parseJsonObject(answer));
      if (parsed) return { intent: parsed, source: 'ai' };
    } catch {
      // Fall through to the rule-based parse: the user still gets an answer.
    }
  }
  return { intent: heuristic(prompt), source: 'rules' };
}

function nodeForDevice(nodes: VpnNodeRow[], device: DeviceRow): VpnNodeRow | null {
  if (device.vpn_node_id) {
    const match = nodes.find((node) => node.id === device.vpn_node_id);
    if (match) return match;
  }
  return nodes.find((node) => node.server_id === device.server_id) ?? null;
}

/**
 * Plain English in, applied configuration out. The model only classifies the
 * request; every change is applied by this function against real node metrics,
 * and the new configuration is issued by the same code path as the device page.
 */
export default async function aiNaturalLanguageConfigurator(ctx: Ctx) {
  const { profile } = requireUser(ctx.auth);
  const body = object(ctx.body, ['prompt', 'deviceId'], 'request');
  const prompt = str(body.prompt, 'prompt', { min: 3, max: 300 });
  const deviceId = uuid(body.deviceId, 'deviceId');

  const device = await db.selectOne<DeviceRow>(
    'devices',
    `id=eq.${db.eq(deviceId)}&profile_id=eq.${db.eq(profile.id)}&revoked_at=is.null&select=*`,
  );
  if (!device) throw new ApiError('not_found', 'That device is not on your account any more.');

  const nodes = await listNodes();
  const current = nodeForDevice(nodes, device);
  const { intent, source } = await parseIntent(prompt);

  // A region the user named is a requirement, not a hint: only that region is
  // considered when it has an online node at all.
  const regional = nodesInRegion(nodes, intent.region);
  const ranked = rankNodes(regional.length > 0 ? regional : nodes, intent.useCase, intent.region ?? 'Europe');
  const target = ranked[0]?.node ?? current ?? nodes[0];
  if (!target) throw new ApiError('service_unavailable', 'The fleet is empty, so there is nothing to route to.');

  const enableAiDns = intent.aiDnsShield ?? device.ai_dns_shield_enabled;
  const existing = device.split_tunnel_rules ?? [];
  const rules = [...new Set([...existing, ...intent.excludeCidrs, ...intent.excludeDomains])].slice(0, 20);

  const nodeChanged = target.id !== current?.id;
  const shieldChanged = enableAiDns !== device.ai_dns_shield_enabled;
  const rulesChanged = rules.length !== existing.length;
  const changed = nodeChanged || shieldChanged || rulesChanged;

  const actions: string[] = [];
  if (nodeChanged) actions.push(`Moved the device to ${target.name}`);
  if (shieldChanged) actions.push(`AI Threat Shield ${enableAiDns ? 'on' : 'off'}`);
  if (rulesChanged) actions.push(`Split tunnel now excludes ${rules.length} entr${rules.length === 1 ? 'y' : 'ies'}`);

  if (!changed) {
    return {
      reply: `Nothing needed to change: ${device.name} already routes through ${current?.name ?? target.name} with those settings.`,
      intent,
      intentSource: source,
      actions: ['No change applied'],
      regenerated: false,
      node: toNodeView(target),
    };
  }

  const oldNode = current ?? target;
  const oldEndpoint = await db.selectOne<{ endpoint_host: string; endpoint_port: number }>(
    'servers',
    `id=eq.${db.eq(oldNode.server_id ?? '')}&select=endpoint_host,endpoint_port`,
  );

  const issued = await reissueDevice({
    device: {
      id: device.id,
      name: device.name,
      public_key: device.public_key,
      assigned_ip: device.assigned_ip,
      server_id: device.server_id,
      split_tunnel_rules: existing,
    },
    profileId: profile.id,
    from: {
      agentUrl: oldNode.management_api_url,
      agentToken: oldNode.management_api_secret,
      serverId: oldNode.server_id ?? oldNode.id,
      endpointHost: oldEndpoint?.endpoint_host ?? '127.0.0.1',
      endpointPort: oldEndpoint?.endpoint_port ?? oldNode.wg_port,
    },
    node: target,
    enableAiDns,
    splitRules: rules,
  });

  return {
    reply: `Done. ${device.name} now exits through ${target.city} (${target.name}) for ${intent.useCase.toLowerCase()}${
      enableAiDns ? ', with the AI DNS shield on' : ''
    }. Download the new configuration to apply it.`,
    intent,
    intentSource: source,
    actions,
    regenerated: true,
    device: { id: device.id, name: device.name, assignedIp: issued.assignedIp, publicKey: issued.publicKey },
    node: toNodeView(target),
    config: issued.config,
    fileName: issued.fileName,
    qrDataUrl: await qrDataUrl(issued.config),
    dns: issued.dns,
    simulated: isSimulated(),
  };
}
