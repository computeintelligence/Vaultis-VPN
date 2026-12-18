/**
 * Vaultis API. Every Vaultis data path goes through a function in
 * `base44/functions/<name>/entry.ts`; this server only wires HTTP to them.
 *
 * The browser never talks to Supabase and never sees a service-role key.
 */
import express, { type Request, type Response } from 'express';
import { me, SESSION_COOKIE } from './functions/_shared/auth.ts';
import type { Ctx, Handler } from './functions/_shared/context.ts';
import { ApiError, failure, success } from './functions/_shared/errors.ts';
import { isConfigured } from './functions/_shared/supabase.ts';

import aiNaturalLanguageConfigurator from './functions/aiNaturalLanguageConfigurator/entry.ts';
import aiSmartRouteRecommend from './functions/aiSmartRouteRecommend/entry.ts';
import assistantApply from './functions/assistantApply/entry.ts';
import assistantInterpret from './functions/assistantInterpret/entry.ts';
import authLogin from './functions/authLogin/entry.ts';
import authLogout from './functions/authLogout/entry.ts';
import authMe from './functions/authMe/entry.ts';
import authSignup from './functions/authSignup/entry.ts';
import authUpdateProfile from './functions/authUpdateProfile/entry.ts';
import classifyDomain from './functions/classifyDomain/entry.ts';
import connectTunnel from './functions/connectTunnel/entry.ts';
import createDevice from './functions/createDevice/entry.ts';
import disconnectTunnel from './functions/disconnectTunnel/entry.ts';
import generateDockerDeployScript from './functions/generateDockerDeployScript/entry.ts';
import generateWireGuardConfig from './functions/generateWireGuardConfig/entry.ts';
import getBilling from './functions/getBilling/entry.ts';
import getOpsFleet from './functions/getOpsFleet/entry.ts';
import getOverview from './functions/getOverview/entry.ts';
import getProfile from './functions/getProfile/entry.ts';
import getSettings from './functions/getSettings/entry.ts';
import getSplitTunnel from './functions/getSplitTunnel/entry.ts';
import getThreatFeed from './functions/getThreatFeed/entry.ts';
import getThreatStats from './functions/getThreatStats/entry.ts';
import getTunnelStatus from './functions/getTunnelStatus/entry.ts';
import listDevices from './functions/listDevices/entry.ts';
import listServers from './functions/listServers/entry.ts';
import nodeHealthWebhook from './functions/nodeHealthWebhook/entry.ts';
import revokeDevice from './functions/revokeDevice/entry.ts';
import rotateDeviceKeys from './functions/rotateDeviceKeys/entry.ts';
import runOpsAction from './functions/runOpsAction/entry.ts';
import saveServerPreference from './functions/saveServerPreference/entry.ts';
import saveSettings from './functions/saveSettings/entry.ts';
import saveSplitTunnel from './functions/saveSplitTunnel/entry.ts';
import setDeviceShield from './functions/setDeviceShield/entry.ts';
import startCheckout from './functions/startCheckout/entry.ts';

const handlers: Record<string, Handler> = {
  aiNaturalLanguageConfigurator,
  aiSmartRouteRecommend,
  assistantApply,
  assistantInterpret,
  authLogin,
  authLogout,
  authMe,
  authSignup,
  authUpdateProfile,
  classifyDomain,
  connectTunnel,
  createDevice,
  disconnectTunnel,
  generateDockerDeployScript,
  generateWireGuardConfig,
  getBilling,
  getOpsFleet,
  getOverview,
  getProfile,
  getSettings,
  getSplitTunnel,
  getThreatFeed,
  getThreatStats,
  getTunnelStatus,
  listDevices,
  listServers,
  nodeHealthWebhook,
  revokeDevice,
  rotateDeviceKeys,
  runOpsAction,
  saveServerPreference,
  saveSettings,
  saveSplitTunnel,
  setDeviceShield,
  startCheckout,
};

const PORT = Number(process.env.PORT ?? 8787);
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function sessionCookie(value: string, maxAge: number, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, storage: isConfigured() ? 'configured' : 'missing' });
});

app.post('/api/functions/:name', async (req: Request, res: Response) => {
  const handler = handlers[req.params.name ?? ''];
  if (!handler) {
    res.status(404).json(failure(new ApiError('not_found', 'Unknown Vaultis function.')));
    return;
  }

  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  const secure = req.headers['x-forwarded-proto'] === 'https';
  const cookies: string[] = [];

  try {
    const auth = await me(token);
    const ctx: Ctx = {
      body: req.body,
      auth,
      token,
      setSession: (value) => {
        cookies.push(
          value === null
            ? sessionCookie('', 0, secure)
            : sessionCookie(value, SESSION_MAX_AGE, secure),
        );
      },
    };

    const data = await handler(ctx);
    if (cookies.length > 0) res.setHeader('Set-Cookie', cookies);
    res.json(success(data));
  } catch (error) {
    if (cookies.length > 0) res.setHeader('Set-Cookie', cookies);
    if (error instanceof ApiError) {
      res.status(error.status).json(failure(error));
      return;
    }
    // Log the failure kind only — never a request body, which may hold user text.
    const detail = error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : 'unknown';
    console.error(`[vaultis] ${req.params.name} failed: ${detail}`);
    res.status(500).json(failure(new ApiError('internal_error', 'Something went wrong on our side. Try again.')));
  }
});

/**
 * Public telemetry endpoint for the container on each node. It carries no
 * session: the caller proves itself with the node's own push key, which the
 * handler compares against the node row.
 */
app.post('/api/webhooks/node-health/:nodeId', async (req: Request, res: Response) => {
  const payload =
    req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
  try {
    const data = await nodeHealthWebhook({
      body: { ...payload, nodeId: req.params.nodeId },
      auth: null,
      setSession: () => {},
    });
    res.json(success(data));
  } catch (error) {
    if (error instanceof ApiError) {
      res.status(error.status).json(failure(error));
      return;
    }
    console.error(`[vaultis] nodeHealthWebhook failed: ${error instanceof Error ? error.name : 'unknown'}`);
    res.status(500).json(failure(new ApiError('internal_error', 'Telemetry was not accepted. Try again.')));
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[vaultis] api listening on ${PORT}`);
});
