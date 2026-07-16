import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { characters, classSubclasses, profiles, users } from '../db/schema.js';
import type { AppVariables } from '../auth/session.js';
import { parseProfile, emptyProfile, type ProfileState, type CharacterSkins } from '../lib/types.js';
import { nowIso } from '../lib/crypto.js';

export const api = new Hono<{ Variables: AppVariables }>();

api.get('/health', (c) => c.json({ ok: true }));

api.get('/config', async (c) => {
  const { config } = await import('../config.js');
  return c.json({
    basePath: config.basePath || '/',
    oidcEnabled: config.oidc.enabled,
    adminPath: config.adminPath,
  });
});

api.get('/characters', (c) => {
  const rows = db.select().from(characters).all();
  const list = rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      class: r.class,
      subclass: r.subclass,
      rarity: r.rarity,
      skins: JSON.parse(r.skins || '{}') as CharacterSkins,
      meta: { created: r.createdAt ?? undefined, modified: r.modifiedAt ?? undefined },
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return c.json({ characters: list });
});

api.get('/character/:id/skins', (c) => {
  const row = db.select().from(characters).where(eq(characters.id, c.req.param('id'))).get();
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(JSON.parse(row.skins || '{}'));
});

api.get('/subclasses', (c) => {
  const rows = db.select().from(classSubclasses).all();
  const map: Record<string, string[]> = {};
  for (const r of rows) map[r.className] = JSON.parse(r.subclasses || '[]');
  return c.json(map);
});

api.get('/me', (c) => {
  const user = c.get('user');
  if (!user) return c.json({ user: null });
  return c.json({ user });
});

api.get('/profile', (c) => {
  const user = c.get('user');
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const row = db.select().from(profiles).where(eq(profiles.userId, user.id)).get();
  if (!row) return c.json(emptyProfile());
  return c.json(parseProfile(row));
});

api.post('/save', async (c) => {
  const body = await c.req.json<{
    userId?: string;
    layout?: string[];
    marks?: ProfileState['marks'];
    skins?: ProfileState['skins'];
  }>();

  const sessionUser = c.get('user');
  const userId = body.userId || sessionUser?.id;
  if (!userId) return c.json({ error: 'userId required' }, 400);

  const exists = db.select().from(users).where(eq(users.id, userId)).get();
  if (!exists) return c.json({ error: 'User not found' }, 404);

  const state: ProfileState = {
    layout: body.layout ?? [],
    marks: body.marks ?? {},
    skins: body.skins ?? {},
  };
  const updatedAt = nowIso();
  const existing = db.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (existing) {
    db.update(profiles)
      .set({
        layout: JSON.stringify(state.layout),
        marks: JSON.stringify(state.marks),
        skins: JSON.stringify(state.skins),
        updatedAt,
      })
      .where(eq(profiles.userId, userId))
      .run();
  } else {
    db.insert(profiles)
      .values({
        userId,
        layout: JSON.stringify(state.layout),
        marks: JSON.stringify(state.marks),
        skins: JSON.stringify(state.skins),
        updatedAt,
      })
      .run();
  }
  return c.json({ ok: true, updatedAt });
});

api.post('/import', async (c) => {
  const body = await c.req.json<ProfileState>();
  if (!Array.isArray(body.layout) || typeof body.marks !== 'object') {
    return c.json({ error: 'Invalid profile JSON' }, 400);
  }
  return c.json({ ok: true, profile: body });
});
