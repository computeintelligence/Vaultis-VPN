/**
 * The single API layer. Every screen talks to Vaultis through these functions —
 * no mock state, and no direct database access from the browser.
 */

export type ApiErrorCode =
  | 'network_error'
  | 'bad_response'
  | 'invalid_input'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'upstream_error'
  | 'service_unavailable'
  | 'internal_error';

export class VaultisError extends Error {
  readonly code: ApiErrorCode;
  readonly field?: string;

  constructor(code: ApiErrorCode, message: string, field?: string) {
    super(message);
    this.name = 'VaultisError';
    this.code = code;
    this.field = field;
  }
}

export type User = { id: string; email: string; displayName: string };

export type Profile = {
  id: string;
  base44_user_id: string;
  display_name: string;
  username: string;
  role: 'member' | 'admin';
  plan_code: string;
  trial_ends_at: string | null;
  created_at: string;
};

export type SessionInfo = {
  authenticated: boolean;
  user: User | null;
  profile: Profile | null;
};

export type Server = {
  id: string;
  city: string;
  countryCode: string;
  flag: string;
  region: string;
  loadPct: number;
  latencyMs: number;
  ramOnly: boolean;
  status: 'online' | 'degraded' | 'offline';
  bars: number;
};

export type Protocol = 'WireGuard' | 'OpenVPN' | 'Shadowsocks';
export type Activity = 'Browsing' | '4K streaming' | 'Gaming';

export type Overview = {
  profile: { displayName: string; username: string; role: 'member' | 'admin'; planCode: string; trialEndsAt: string | null };
  settings: { protocol: Protocol; killSwitch: boolean; threatShield: boolean; obfuscation: boolean };
  route: {
    entry: Server;
    exit: Server;
    multiHop: boolean;
    activity: Activity;
    protocol: Protocol;
  };
  devices: { total: number; provisioned: number; simulated: boolean };
  simulated: boolean;
};

export type ServerList = {
  servers: Server[];
  /** The real exit nodes a device can be issued from. */
  nodes: VpnNode[];
  recommended: string;
  recommendedId: string;
  activity: Activity;
  preference: { entryServerId: string | null; exitServerId: string | null; multiHop: boolean; protocol: Protocol };
  simulated: boolean;
};

export type TunnelState = {
  connected: boolean;
  /** True only when a real node lists the peer and reports a handshake. */
  protected: boolean;
  simulated: boolean;
  handshake?: string | null;
  nodeCity?: string | null;
  exitIp?: string | null;
  deviceId?: string | null;
  route?: Overview['route'];
  note?: string;
};

export type Device = {
  id: string;
  name: string;
  platform: 'phone' | 'desktop' | 'tablet' | 'router';
  assignedIp: string;
  publicKey: string;
  provisionStatus: 'simulated' | 'provisioned' | 'revoked';
  createdAt: string;
  server: { id: string; city: string; flag: string } | null;
  aiDnsShieldEnabled?: boolean;
  splitTunnelRules?: string[];
  lastHandshake?: string | null;
  node?: VpnNode | null;
};

/** What the node itself reports about one device: a real handshake, a real exit. */
export type DeviceTunnel = {
  id: string;
  name: string;
  platform: Device['platform'];
  connected: boolean;
  handshakeSec: number | null;
  nodeCity: string | null;
  exitIp: string | null;
};

export type IssuedDevice = {
  device: Device & { node?: VpnNode; aiDnsShieldEnabled?: boolean };
  config: string;
  fileName: string;
  shownOnce: boolean;
  simulated: boolean;
  /** PNG data URL of the same configuration, for the mobile apps to scan. */
  qrDataUrl?: string;
  dns?: string[];
  /** The address the device dials. */
  endpoint?: { host: string; port: number };
};

export type SplitTunnel = {
  mode: 'exclude' | 'include';
  apps: { appId: string; label: string; color: string; glyph: string; throughVpn: boolean }[];
};

export type Settings = {
  protocol: Protocol;
  killSwitch: boolean;
  threatShield: boolean;
  obfuscation: boolean;
  splitTunnelMode: 'exclude' | 'include';
  simulated: boolean;
};

export type ThreatVerdict = {
  domain: string;
  category: 'Phishing' | 'Malware C2' | 'Tracker' | 'New domain' | 'Clean';
  verdict: 'blocked' | 'allowed';
  confidence: number | null;
  reason: string;
  enforced: boolean;
  simulated: boolean;
};

export type ThreatStats = {
  blockedToday: number;
  zeroDay: number;
  categories: { category: string; count: number }[];
  /** Real round trip of a DNS answer on the node; null when it did not answer. */
  dnsCheckMs: number | null;
  node: {
    reachable: boolean;
    enabled: boolean;
    address: string | null;
    city: string | null;
    blocklist: number;
    blockedQueries: number;
    topBlocked: { domain: string; count: number }[];
    /** The address a device inside the node's tunnel is seen as. */
    egressIp: string | null;
  };
  simulated: boolean;
};

export type AssistantPlan = {
  reply: string;
  changes: Record<string, unknown>;
};

export type AssistantResult = { applied: { field: string; label: string }[] };

export type ProfileDetail = {
  displayName: string;
  email: string;
  username: string;
  role: 'member' | 'admin';
  accountType: string;
  subscriptionStatus: string;
  firstLogin: string;
  expiresAt: string | null;
  memberDays: number;
  devices: { total: number; provisioned: number; simulated: boolean };
  simulated: boolean;
};

export type Plan = {
  code: string;
  name: string;
  priceCents: number;
  interval: 'month' | 'year';
  maxDevices: number;
  tagline: string;
  features: string[];
};

export type Billing = {
  currentPlan: { code: string; name: string; priceCents: number; interval: string; maxDevices: number } | null;
  subscription: { status: string; startedAt: string; renewsAt: string | null; simulated: boolean } | null;
  plans: Plan[];
  devicesUsed: number;
  simulated: boolean;
};

export type OpsFleet = {
  nodes: { serverId: string; city: string; loadPct: number; status: string; peers: number }[];
  /** The Docker fleet behind the catalogue: provider, load, bandwidth, health. */
  vpnNodes?: VpnNode[];
  events: { id: string; kind: string; message: string; outcome: string; createdAt: string }[];
  simulated: boolean;
};

export type OpsOutcome = {
  action: string;
  steps: { message: string; outcome: string }[];
  simulated: boolean;
  mode: string;
};

export type UseCase = 'General Privacy' | '4K Streaming' | 'Low-Ping Gaming' | 'Strict Censorship Bypass';

/** A Docker exit node the control plane manages. */
export type VpnNode = {
  id: string;
  serverId: string | null;
  name: string;
  countryCode: string;
  city: string;
  publicIp: string | null;
  wgPort: number;
  provider: string;
  status: 'online' | 'degraded' | 'provisioning' | 'offline';
  cpuLoadPercent: number;
  bandwidthUsedGb: number;
  bandwidthLimitGb: number;
  latencyMs: number;
  activePeersCount: number;
  aiHealthScore: number;
  hasManagementApi: boolean;
};

export type SmartRoute = {
  useCase: UseCase;
  region: string;
  recommendation: { node: VpnNode; score: number; reasons: string[] };
  alternatives: { node: VpnNode; score: number }[];
  explanation: string;
  useCases: UseCase[];
};

export type ThreatFeed = {
  days: number;
  total: number;
  byCategory: { category: string; count: number }[];
  entries: {
    id: string;
    domain: string;
    category: string;
    confidence: number;
    blockedAt: string;
    nodeCity: string | null;
  }[];
};

export type AssistantConfigResult = {
  reply: string;
  intentSource: 'ai' | 'rules';
  actions: string[];
  regenerated: boolean;
  node: VpnNode;
  device?: { id: string; name: string; assignedIp: string; publicKey: string };
  config?: string;
  fileName?: string;
  qrDataUrl?: string;
  dns?: string[];
  simulated?: boolean;
};

export type DeployBundle = { node: VpnNode; script: string; compose: string; webhookUrl: string };

type Envelope<T> = { ok?: boolean; data?: T; error?: { code?: ApiErrorCode; message?: string; field?: string } };

async function call<T>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/functions/${name}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new VaultisError('network_error', 'We could not reach Vaultis. Check your connection and try again.');
  }

  let envelope: Envelope<T> | null = null;
  try {
    envelope = (await response.json()) as Envelope<T>;
  } catch {
    envelope = null;
  }

  if (!envelope || typeof envelope !== 'object') {
    throw new VaultisError('bad_response', 'Vaultis sent an unreadable reply. Reload the page and try again.');
  }
  if (envelope.ok) return envelope.data as T;

  throw new VaultisError(
    envelope.error?.code ?? 'internal_error',
    envelope.error?.message ?? 'Something went wrong. Try again.',
    envelope.error?.field,
  );
}

export const api = {
  // session
  authMe: () => call<SessionInfo>('authMe'),
  signup: (email: string, password: string, displayName: string) =>
    call<{ user: User; profile: Profile }>('authSignup', { email, password, displayName }),
  login: (email: string, password: string) => call<{ user: User; profile: Profile }>('authLogin', { email, password }),
  logout: () => call<{ signedOut: boolean }>('authLogout'),
  updateProfile: (displayName: string) => call<{ profile: Profile }>('authUpdateProfile', { displayName }),

  // overview and routing
  getOverview: () => call<Overview>('getOverview'),
  listServers: (activity?: Activity) => call<ServerList>('listServers', activity ? { activity } : {}),
  saveServerPreference: (patch: Partial<{ entryServerId: string; exitServerId: string; multiHop: boolean; activity: Activity; protocol: Protocol }>) =>
    call<{ preference: unknown }>('saveServerPreference', patch),
  connectTunnel: () => call<TunnelState>('connectTunnel'),
  disconnectTunnel: () => call<TunnelState>('disconnectTunnel'),

  // devices
  listDevices: () => call<{ devices: Device[]; simulated: boolean }>('listDevices'),
  getTunnelStatus: () => call<{ devices: DeviceTunnel[]; simulated: boolean }>('getTunnelStatus'),
  createDevice: (name: string, platform: Device['platform'], serverId?: string) =>
    call<IssuedDevice>('createDevice', { name, platform, ...(serverId ? { serverId } : {}) }),
  rotateDeviceKeys: (deviceId: string) => call<IssuedDevice>('rotateDeviceKeys', { deviceId }),
  revokeDevice: (deviceId: string) => call<{ revoked: boolean; deviceId: string }>('revokeDevice', { deviceId }),
  generateConfig: (
    nodeId: string,
    deviceName: string,
    enableAiDns: boolean,
    platform?: Device['platform'],
    splitTunnelRules?: string[],
  ) =>
    call<IssuedDevice>('generateWireGuardConfig', {
      nodeId,
      deviceName,
      enableAiDns,
      ...(platform ? { platform } : {}),
      ...(splitTunnelRules ? { splitTunnelRules } : {}),
    }),
  setDeviceShield: (deviceId: string, enabled: boolean) =>
    call<{ deviceId: string; aiDnsShieldEnabled: boolean; note: string }>('setDeviceShield', { deviceId, enabled }),

  // split tunnel, settings
  getSplitTunnel: () => call<SplitTunnel>('getSplitTunnel'),
  saveSplitTunnel: (patch: { appId: string; throughVpn: boolean } | { mode: SplitTunnel['mode'] }) =>
    call<Record<string, unknown>>('saveSplitTunnel', patch),
  getSettings: () => call<Settings>('getSettings'),
  saveSettings: (patch: Partial<{ protocol: Protocol; killSwitch: boolean; threatShield: boolean; obfuscation: boolean; splitTunnelMode: SplitTunnel['mode'] }>) =>
    call<Omit<Settings, 'simulated'>>('saveSettings', patch),

  // AI
  classifyDomain: (domain: string) => call<ThreatVerdict>('classifyDomain', { domain }),
  getThreatStats: () => call<ThreatStats>('getThreatStats'),
  getThreatFeed: () => call<ThreatFeed>('getThreatFeed'),
  assistantInterpret: (text: string) => call<AssistantPlan>('assistantInterpret', { text }),
  assistantApply: (changes: Record<string, unknown>) => call<AssistantResult>('assistantApply', { changes }),
  smartRoute: (useCase: UseCase, userRegion?: string) =>
    call<SmartRoute>('aiSmartRouteRecommend', { useCase, ...(userRegion ? { userRegion } : {}) }),
  configureInPlainEnglish: (prompt: string, deviceId: string) =>
    call<AssistantConfigResult>('aiNaturalLanguageConfigurator', { prompt, deviceId }),

  // account
  getProfile: () => call<ProfileDetail>('getProfile'),
  getBilling: () => call<Billing>('getBilling'),
  startCheckout: (planCode: string) => call<{ simulated: boolean; message: string }>('startCheckout', { planCode }),

  // operator console
  getOpsFleet: () => call<OpsFleet>('getOpsFleet'),
  deployNode: (input: {
    nodeId?: string;
    name?: string;
    countryCode?: string;
    city?: string;
    publicIp?: string;
    provider?: string;
    wgPort?: number;
    bandwidthLimitGb?: number;
  }) => call<DeployBundle>('generateDockerDeployScript', input),
  runOpsAction: (action: 'traffic_spike' | 'node_failure' | 'port_scan') => call<OpsOutcome>('runOpsAction', { action }),
};

export function describeError(error: unknown): string {
  if (error instanceof VaultisError) return error.message;
  return 'Something went wrong. Try again.';
}

export function money(cents: number): string {
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

export function shortDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().slice(0, 10).replace(/-/g, '/');
}
