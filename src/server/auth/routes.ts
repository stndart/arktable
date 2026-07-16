import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { profiles, users } from '../db/schema.js';
import type { AppVariables } from '../auth/session.js';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  setSessionCookie,
} from '../auth/session.js';
import { getCookie } from 'hono/cookie';
import { hashPassword, newId, nowIso, verifyPassword } from '../lib/crypto.js';
import { emptyProfile } from '../lib/types.js';
import { config, withBase } from '../config.js';
import {
  beginOidcLogin,
  handleOidcCallback,
  oidcConfigured,
} from '../auth/oidc.js';

export const authRoutes = new Hono<{ Variables: AppVariables }>();

authRoutes.get('/oidc/status', (c) =>
  c.json({ enabled: oidcConfigured(), issuer: config.oidc.issuer || null }),
);

authRoutes.get('/oidc/start', async (c) => {
  if (!oidcConfigured()) return c.json({ error: 'OIDC disabled' }, 400);
  try {
    const url = await beginOidcLogin(c);
    return c.redirect(url);
  } catch (e) {
    console.error(e);
    return c.json({ error: 'OIDC start failed' }, 500);
  }
});

/** Authelia redirect_uri target: {BASE_PATH}/auth/callback */
authRoutes.get('/callback', async (c) => {
  if (!oidcConfigured()) return c.json({ error: 'OIDC disabled' }, 400);
  try {
    const user = await handleOidcCallback(c);
    const sid = await createSession(user.id);
    setSessionCookie(c, sid);
    return c.redirect(withBase('/') || '/');
  } catch (e) {
    console.error('OIDC callback error', e);
    return c.redirect(`${withBase('/') || '/'}?auth_error=1`);
  }
});

authRoutes.post('/register', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  if (!email || !password || password.length < 4) {
    return c.json({ error: 'Email and password (min 4) required' }, 400);
  }
  const existing = db.select().from(users).where(eq(users.email, email)).get();
  if (existing) return c.json({ error: 'Email already registered' }, 409);

  const id = newId();
  const passwordHash = await hashPassword(password);
  const createdAt = nowIso();
  db.insert(users)
    .values({
      id,
      email,
      passwordHash,
      passwordAlgo: 'scrypt',
      createdAt,
    })
    .run();

  const defaultLayout = ['wisadel', 'schwarz'];
  db.insert(profiles)
    .values({
      userId: id,
      layout: JSON.stringify(defaultLayout),
      marks: JSON.stringify({}),
      skins: JSON.stringify({}),
      updatedAt: createdAt,
    })
    .run();

  const sid = await createSession(id);
  setSessionCookie(c, sid);
  return c.json({ user: { id, email }, profile: { ...emptyProfile(), layout: defaultLayout } });
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const user = db.select().from(users).where(eq(users.email, email)).get();
  if (!user || !user.passwordHash) return c.json({ error: 'Invalid credentials' }, 401);

  const result = await verifyPassword(password, user.passwordHash, user.passwordAlgo);
  if (!result.ok) return c.json({ error: 'Invalid credentials' }, 401);

  if (result.upgradeToScrypt) {
    db.update(users)
      .set({ passwordHash: result.upgradeToScrypt, passwordAlgo: 'scrypt' })
      .where(eq(users.id, user.id))
      .run();
  }

  const sid = await createSession(user.id);
  setSessionCookie(c, sid);
  return c.json({ user: { id: user.id, email: user.email } });
});

authRoutes.post('/logout', async (c) => {
  const sid = getCookie(c, 'ark_session');
  if (sid) await destroySession(sid);
  clearSessionCookie(c);
  return c.json({ ok: true });
});
