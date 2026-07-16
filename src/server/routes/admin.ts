import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { characters, classSubclasses } from '../db/schema.js';
import type { AppVariables } from '../auth/session.js';
import { adminAuthorized } from '../auth/session.js';
import { charactersDir, uploadsDir } from '../config.js';
import { nowIso } from '../lib/crypto.js';
import type { CharacterSkins } from '../lib/types.js';

export const adminRoutes = new Hono<{ Variables: AppVariables }>();

adminRoutes.use('*', async (c, next) => {
  if (!adminAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  await next();
});

function ensureDirs() {
  fs.mkdirSync(charactersDir(), { recursive: true });
  fs.mkdirSync(uploadsDir(), { recursive: true });
}

adminRoutes.get('/files', (c) => {
  ensureDirs();
  const files = fs.readdirSync(charactersDir()).filter((f) => f.toLowerCase().endsWith('.png'));
  const indexed = db.select().from(characters).all();
  const bySkin = new Map<string, string>();
  for (const ch of indexed) {
    const skins = JSON.parse(ch.skins || '{}') as CharacterSkins;
    if (skins.default) bySkin.set(skins.default, ch.id);
    for (const alt of skins.alternates || []) bySkin.set(alt, ch.id);
  }
  return c.json({
    files: files.map((filename) => ({
      filename,
      indexed: bySkin.has(filename),
      characterId: bySkin.get(filename) || null,
    })),
    characters: indexed.map((r) => ({
      id: r.id,
      name: r.name,
      class: r.class,
      subclass: r.subclass,
      rarity: r.rarity,
      skins: JSON.parse(r.skins || '{}'),
    })),
  });
});

adminRoutes.post('/update-file', async (c) => {
  const body = await c.req.json<{
    id: string;
    name: string;
    class: string;
    subclass?: string;
    rarity: string;
    filename?: string;
    setDefault?: boolean;
  }>();
  if (!body.id || !body.name || !body.class || !body.rarity) {
    return c.json({ error: 'Missing fields' }, 400);
  }
  const existing = db.select().from(characters).where(eq(characters.id, body.id)).get();
  const now = nowIso();
  if (existing) {
    const skins = JSON.parse(existing.skins || '{}') as CharacterSkins;
    if (body.filename) {
      if (body.setDefault || !skins.default) {
        if (skins.default && skins.default !== body.filename) {
          skins.alternates = [...new Set([...(skins.alternates || []), skins.default])];
        }
        skins.default = body.filename;
        skins.alternates = (skins.alternates || []).filter((a) => a !== body.filename);
      } else if (body.filename !== skins.default) {
        skins.alternates = [...new Set([...(skins.alternates || []), body.filename])];
      }
    }
    db.update(characters)
      .set({
        name: body.name,
        class: body.class,
        subclass: body.subclass || '',
        rarity: String(body.rarity),
        skins: JSON.stringify(skins),
        modifiedAt: now,
      })
      .where(eq(characters.id, body.id))
      .run();
  } else {
    const skins: CharacterSkins = {
      default: body.filename || `${body.id}.png`,
      alternates: [],
    };
    db.insert(characters)
      .values({
        id: body.id,
        name: body.name,
        class: body.class,
        subclass: body.subclass || '',
        rarity: String(body.rarity),
        skins: JSON.stringify(skins),
        createdAt: now,
        modifiedAt: now,
      })
      .run();
  }
  return c.json({ ok: true });
});

adminRoutes.post('/upload-skin', async (c) => {
  ensureDirs();
  const form = await c.req.parseBody();
  const file = form.file;
  const characterId = String(form.characterId || '');
  if (!characterId || !(file instanceof File)) {
    return c.json({ error: 'file and characterId required' }, 400);
  }
  const existing = db.select().from(characters).where(eq(characters.id, characterId)).get();
  if (!existing) return c.json({ error: 'Character not found' }, 404);

  const skins = JSON.parse(existing.skins || '{}') as CharacterSkins;
  const used = new Set<number>();
  const allNames = [skins.default, ...(skins.alternates || [])];
  for (const name of allNames) {
    const m = name?.match(new RegExp(`^${characterId}_skin(\\d+)\\.png$`));
    if (m) used.add(Number(m[1]));
  }
  let n = 1;
  while (used.has(n)) n++;
  const filename = `${characterId}_skin${n}.png`;
  const buf = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(charactersDir(), filename), buf);
  skins.alternates = [...(skins.alternates || []), filename];
  db.update(characters)
    .set({ skins: JSON.stringify(skins), modifiedAt: nowIso() })
    .where(eq(characters.id, characterId))
    .run();
  return c.json({ ok: true, filename });
});

adminRoutes.post('/set-default-skin', async (c) => {
  const body = await c.req.json<{ characterId: string; filename: string }>();
  const existing = db
    .select()
    .from(characters)
    .where(eq(characters.id, body.characterId))
    .get();
  if (!existing) return c.json({ error: 'Not found' }, 404);
  const skins = JSON.parse(existing.skins || '{}') as CharacterSkins;
  const prev = skins.default;
  skins.default = body.filename;
  skins.alternates = [
    ...new Set([...(skins.alternates || []).filter((a) => a !== body.filename), prev].filter(Boolean)),
  ] as string[];
  db.update(characters)
    .set({ skins: JSON.stringify(skins), modifiedAt: nowIso() })
    .where(eq(characters.id, body.characterId))
    .run();
  return c.json({ ok: true });
});

adminRoutes.delete('/delete-file', async (c) => {
  const body = await c.req.json<{ filename: string }>();
  const filename = body.filename;
  if (!filename) return c.json({ error: 'filename required' }, 400);
  const filePath = path.join(charactersDir(), filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  const all = db.select().from(characters).all();
  for (const ch of all) {
    const skins = JSON.parse(ch.skins || '{}') as CharacterSkins;
    let changed = false;
    if (skins.default === filename) {
      const next = skins.alternates?.[0];
      if (next) {
        skins.default = next;
        skins.alternates = skins.alternates.slice(1);
      } else {
        db.delete(characters).where(eq(characters.id, ch.id)).run();
        continue;
      }
      changed = true;
    } else if (skins.alternates?.includes(filename)) {
      skins.alternates = skins.alternates.filter((a) => a !== filename);
      changed = true;
    }
    if (changed) {
      db.update(characters)
        .set({ skins: JSON.stringify(skins), modifiedAt: nowIso() })
        .where(eq(characters.id, ch.id))
        .run();
    }
  }
  return c.json({ ok: true });
});

adminRoutes.post('/upload-character', async (c) => {
  ensureDirs();
  const form = await c.req.parseBody();
  const file = form.file;
  const id = String(form.id || '').trim();
  const name = String(form.name || '').trim();
  const klass = String(form.class || '').trim();
  const subclass = String(form.subclass || '').trim();
  const rarity = String(form.rarity || '').trim();
  if (!id || !name || !klass || !rarity || !(file instanceof File)) {
    return c.json({ error: 'Missing fields' }, 400);
  }
  const filename = `${id}.png`;
  fs.writeFileSync(path.join(charactersDir(), filename), Buffer.from(await file.arrayBuffer()));
  const now = nowIso();
  const skins: CharacterSkins = { default: filename, alternates: [] };
  const existing = db.select().from(characters).where(eq(characters.id, id)).get();
  if (existing) {
    db.update(characters)
      .set({
        name,
        class: klass,
        subclass,
        rarity,
        skins: JSON.stringify(skins),
        modifiedAt: now,
      })
      .where(eq(characters.id, id))
      .run();
  } else {
    db.insert(characters)
      .values({
        id,
        name,
        class: klass,
        subclass,
        rarity,
        skins: JSON.stringify(skins),
        createdAt: now,
        modifiedAt: now,
      })
      .run();
  }
  return c.json({ ok: true, filename });
});

adminRoutes.get('/subclasses', (c) => {
  const rows = db.select().from(classSubclasses).all();
  const map: Record<string, string[]> = {};
  for (const r of rows) map[r.className] = JSON.parse(r.subclasses || '[]');
  return c.json(map);
});
