import * as client from 'openid-client';
import type { Context } from 'hono';
import { eq } from 'drizzle-orm';
import { config, withBase } from '../config.js';
import { db } from '../db/index.js';
import { profiles, users } from '../db/schema.js';
import { newId, nowIso } from '../lib/crypto.js';

let cachedConfig: client.Configuration | null = null;

/** In-memory PKCE store — survives Authelia cross-host redirects without cookies. */
const pkceStore = new Map<string, { verifier: string; redirectUri: string; expiresAt: number }>();
const PKCE_TTL_MS = 10 * 60 * 1000;

function prunePkce() {
  const now = Date.now();
  for (const [k, v] of pkceStore) {
    if (v.expiresAt < now) pkceStore.delete(k);
  }
}

export function oidcConfigured(): boolean {
  return Boolean(config.oidc.enabled && config.oidc.issuer && config.oidc.clientId);
}

/**
 * Build redirect_uri from the request Host so localhost vs 127.0.0.1 match.
 * Force http for local hosts (never https://localhost).
 */
export function oidcRedirectUriFromRequest(c: Context): string {
  const host = c.req.header('x-forwarded-host') || c.req.header('host') || '';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  let proto = (c.req.header('x-forwarded-proto') || '').split(',')[0]?.trim();
  if (isLocal) proto = 'http';
  if (!proto) {
    proto = config.publicOrigin.startsWith('https') && !isLocal ? 'https' : 'http';
  }
  if (host) {
    return `${proto}://${host}${withBase('/auth/callback')}`;
  }
  return `${config.publicOrigin}${withBase('/auth/callback')}`;
}

async function getOidcConfig(): Promise<client.Configuration> {
  if (cachedConfig) return cachedConfig;

  const server = new URL(config.oidc.issuer);
  const discoveryOpts =
    server.protocol === 'http:'
      ? { execute: [client.allowInsecureRequests] }
      : undefined;

  if (config.oidc.publicClient) {
    cachedConfig = await client.discovery(
      server,
      config.oidc.clientId,
      { token_endpoint_auth_method: 'none' },
      client.None(),
      discoveryOpts,
    );
  } else {
    cachedConfig = await client.discovery(
      server,
      config.oidc.clientId,
      { client_secret: config.oidc.clientSecret },
      client.ClientSecretPost(config.oidc.clientSecret),
      discoveryOpts,
    );
  }
  return cachedConfig;
}

export async function beginOidcLogin(c: Context): Promise<string> {
  prunePkce();
  const oidcConfig = await getOidcConfig();
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();
  const redirectUri = oidcRedirectUriFromRequest(c);

  pkceStore.set(state, {
    verifier: codeVerifier,
    redirectUri,
    expiresAt: Date.now() + PKCE_TTL_MS,
  });

  console.log(`OIDC start redirect_uri=${redirectUri}`);

  const url = client.buildAuthorizationUrl(oidcConfig, {
    redirect_uri: redirectUri,
    scope: 'openid profile email',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });
  return url.href;
}

export async function handleOidcCallback(
  c: Context,
): Promise<{ id: string; email: string }> {
  prunePkce();
  const oidcConfig = await getOidcConfig();
  const currentUrl = new URL(c.req.url);
  // Reconstruct absolute URL for openid-client (req.url may be relative)
  const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  let proto = (c.req.header('x-forwarded-proto') || '').split(',')[0]?.trim() || 'http';
  if (isLocal) proto = 'http';
  const incoming = new URL(`${proto}://${host}${currentUrl.pathname}${currentUrl.search}`);

  const state = incoming.searchParams.get('state') || '';
  const stored = state ? pkceStore.get(state) : undefined;
  if (stored) pkceStore.delete(state);

  if (!stored) {
    throw new Error('Missing PKCE state (expired or server restarted) — try Login with Authelia again');
  }

  const callbackUrl = new URL(stored.redirectUri);
  callbackUrl.search = incoming.search;

  const tokens = await client.authorizationCodeGrant(oidcConfig, callbackUrl, {
    pkceCodeVerifier: stored.verifier,
    expectedState: state,
    idTokenExpected: true,
  });

  const claims = tokens.claims();
  let email =
    (claims?.email as string | undefined) ||
    (claims?.preferred_username as string | undefined) ||
    '';
  const sub = String(claims?.sub || '');

  if (!email && tokens.access_token && sub) {
    const info = await client.fetchUserInfo(oidcConfig, tokens.access_token, sub);
    email = String(info.email || info.preferred_username || '');
  }

  if (!email) throw new Error('OIDC user has no email');
  email = email.toLowerCase();

  let user = db.select().from(users).where(eq(users.email, email)).get();
  if (!user && sub) {
    user = db.select().from(users).where(eq(users.oidcSub, sub)).get();
  }

  if (!user) {
    const id = newId();
    const createdAt = nowIso();
    db.insert(users)
      .values({
        id,
        email,
        passwordHash: null,
        passwordAlgo: null,
        oidcSub: sub || null,
        createdAt,
      })
      .run();
    db.insert(profiles)
      .values({
        userId: id,
        layout: JSON.stringify(['wisadel', 'schwarz']),
        marks: JSON.stringify({}),
        skins: JSON.stringify({}),
        updatedAt: createdAt,
      })
      .run();
    user = db.select().from(users).where(eq(users.id, id)).get()!;
  } else if (sub && !user.oidcSub) {
    db.update(users).set({ oidcSub: sub }).where(eq(users.id, user.id)).run();
  }

  return { id: user.id, email: user.email };
}
