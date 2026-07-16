import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context, Next } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { sessions, users } from '../db/schema.js';
import { config, withBase } from '../config.js';
import { newId } from '../lib/crypto.js';

const SESSION_DAYS = 14;
const COOKIE = 'ark_session';

export type AuthUser = {
  id: string;
  email: string;
};

export type AppVariables = {
  user: AuthUser | null;
};

export async function createSession(userId: string): Promise<string> {
  const id = newId();
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  db.insert(sessions)
    .values({ id, userId, expiresAt })
    .run();
  return id;
}

export function setSessionCookie(c: Context, sessionId: string) {
  const host = c.req.header('host') || '';
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  setCookie(c, COOKIE, sessionId, {
    httpOnly: true,
    sameSite: 'Lax',
    path: config.basePath || '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
    secure: !isLocal && config.publicOrigin.startsWith('https'),
  });
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, COOKIE, { path: config.basePath || '/' });
}

export async function destroySession(sessionId: string) {
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

export async function sessionMiddleware(c: Context<{ Variables: AppVariables }>, next: Next) {
  const sid = getCookie(c, COOKIE);
  c.set('user', null);
  if (sid) {
    const row = db
      .select({
        sessionId: sessions.id,
        expiresAt: sessions.expiresAt,
        userId: users.id,
        email: users.email,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.id, sid))
      .get();

    if (row && row.expiresAt > Date.now()) {
      c.set('user', { id: row.userId, email: row.email });
    } else if (row) {
      db.delete(sessions).where(eq(sessions.id, sid)).run();
    }
  }
  await next();
}

export function requireUser(c: Context<{ Variables: AppVariables }>): AuthUser | null {
  return c.get('user');
}

export function adminAuthorized(c: Context): boolean {
  const token =
    c.req.query('token') ||
    c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ||
    c.req.header('x-admin-token');
  return Boolean(token && token === config.adminToken);
}

export function adminPathSegment(): string {
  return config.adminPath;
}

/** Fallback when no request context: PUBLIC_ORIGIN + BASE_PATH + /auth/callback */
export function oidcRedirectUri(): string {
  return `${config.publicOrigin}${withBase('/auth/callback')}`;
}
