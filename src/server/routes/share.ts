import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { profiles, shares } from '../db/schema.js';
import type { AppVariables } from '../auth/session.js';
import { newId, nowIso } from '../lib/crypto.js';
import { emptyProfile, parseProfile, type ProfileState } from '../lib/types.js';

export const shareRoutes = new Hono<{ Variables: AppVariables }>();

shareRoutes.post('/share', async (c) => {
  const body = await c.req.json<Partial<ProfileState> & { parent?: string | null }>();
  const id = newId();
  const now = nowIso();
  db.insert(shares)
    .values({
      id,
      layout: JSON.stringify(body.layout ?? []),
      marks: JSON.stringify(body.marks ?? {}),
      skins: JSON.stringify(body.skins ?? {}),
      parent: body.parent ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return c.json({ shareId: id });
});

shareRoutes.get('/shared/:id', (c) => {
  const row = db.select().from(shares).where(eq(shares.id, c.req.param('id'))).get();
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json(parseProfile(row));
});

shareRoutes.post('/save-shared', async (c) => {
  const body = await c.req.json<
    ProfileState & { snapshotId?: string; shareId?: string }
  >();
  const id = body.snapshotId || body.shareId;
  if (!id) return c.json({ error: 'snapshotId required' }, 400);
  const now = nowIso();
  const existing = db.select().from(shares).where(eq(shares.id, id)).get();
  if (existing) {
    db.update(shares)
      .set({
        layout: JSON.stringify(body.layout ?? []),
        marks: JSON.stringify(body.marks ?? {}),
        skins: JSON.stringify(body.skins ?? {}),
        updatedAt: now,
      })
      .where(eq(shares.id, id))
      .run();
  } else {
    db.insert(shares)
      .values({
        id,
        layout: JSON.stringify(body.layout ?? []),
        marks: JSON.stringify(body.marks ?? {}),
        skins: JSON.stringify(body.skins ?? {}),
        parent: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  return c.json({ ok: true });
});

shareRoutes.get('/shared/user/:userId', (c) => {
  const row = db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, c.req.param('userId')))
    .get();
  if (!row) return c.json(emptyProfile());
  return c.json(parseProfile(row));
});
