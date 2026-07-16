import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { config, dbPath, charactersDir } from '../config.js';
import { db, sqlite } from '../db/index.js';
import { syncMeta } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { nowIso } from '../lib/crypto.js';

function getMeta(key: string): string | null {
  return db.select().from(syncMeta).where(eq(syncMeta.key, key)).get()?.value ?? null;
}

function setMeta(key: string, value: string) {
  const existing = getMeta(key);
  if (existing == null) db.insert(syncMeta).values({ key, value }).run();
  else db.update(syncMeta).set({ value }).where(eq(syncMeta.key, key)).run();
}

function localEpoch(): number {
  const row = sqlite
    .prepare(
      `SELECT MAX(ts) as m FROM (
        SELECT updated_at as ts FROM profiles
        UNION ALL SELECT updated_at FROM shares
        UNION ALL SELECT modified_at FROM characters WHERE modified_at IS NOT NULL
        UNION ALL SELECT created_at FROM characters WHERE created_at IS NOT NULL
      )`,
    )
    .get() as { m: string | null };
  if (!row?.m) return 0;
  return Date.parse(row.m) || 0;
}

function hashDir(dir: string): string {
  if (!fs.existsSync(dir)) return 'empty';
  const hash = createHash('sha256');
  for (const f of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isFile()) {
      hash.update(f);
      hash.update(fs.readFileSync(p));
    }
  }
  return hash.digest('hex');
}

async function backupFetch(pathname: string, init?: RequestInit): Promise<Response> {
  if (!config.backup.ip) throw new Error('BACKUP_IP not set');
  const url = `http://${config.backup.ip.replace(/^https?:\/\//, '')}${pathname}`;
  const headers = new Headers(init?.headers);
  if (config.backup.host) headers.set('Host', config.backup.host);
  const auth = Buffer.from(`${config.backup.user}:${config.backup.password}`).toString('base64');
  headers.set('Authorization', `Basic ${auth}`);
  return fetch(url, { ...init, headers });
}

export async function runSync(forcePush = false): Promise<{ action: string }> {
  if (!config.backup.enabled || !config.backup.ip) {
    return { action: 'skipped' };
  }

  const statusRes = await backupFetch('/v1/status');
  if (!statusRes.ok) throw new Error(`status ${statusRes.status}`);
  const remote = (await statusRes.json()) as {
    epoch: number;
    users_hash: string;
    catalog_hash: string;
  };

  const epoch = localEpoch();
  const catalogHash = hashDir(charactersDir());

  if (!forcePush && remote.epoch > epoch) {
    const snap = await backupFetch('/v1/snapshot');
    if (!snap.ok) throw new Error(`snapshot get ${snap.status}`);
    const buf = Buffer.from(await snap.arrayBuffer());
    await applySnapshotZip(buf);
    setMeta('last_sync_at', nowIso());
    setMeta('last_remote_epoch', String(remote.epoch));
    return { action: 'pulled' };
  }

  if (forcePush || epoch >= remote.epoch) {
    const zip = await buildSnapshotZip(epoch, catalogHash);
    const put = await backupFetch('/v1/snapshot', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/zip', 'X-Epoch': String(epoch) },
      body: new Uint8Array(zip),
    });
    if (!put.ok) throw new Error(`snapshot put ${put.status}`);
    setMeta('last_sync_at', nowIso());
    setMeta('last_local_epoch', String(epoch));
    return { action: 'pushed' };
  }

  return { action: 'noop' };
}

async function buildSnapshotZip(epoch: number, catalogHash: string): Promise<Buffer> {
  // Minimal ZIP via store-only entries (no compression) — enough for sync
  const { zipSync } = await import('./zip.js');
  const files: Record<string, Buffer> = {
    'manifest.json': Buffer.from(
      JSON.stringify({ epoch, catalogHash, createdAt: nowIso() }, null, 2),
    ),
    'arktable.sqlite': fs.readFileSync(dbPath()),
  };
  const dir = charactersDir();
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isFile()) files[`characters/${f}`] = fs.readFileSync(p);
    }
  }
  return zipSync(files);
}

async function applySnapshotZip(buf: Buffer) {
  const { unzipSync } = await import('./zip.js');
  const files = unzipSync(buf);
  const tmpDb = dbPath() + '.incoming';
  if (!files['arktable.sqlite']) throw new Error('snapshot missing db');
  fs.writeFileSync(tmpDb, files['arktable.sqlite']);
  // Replace characters
  const charTmp = charactersDir() + '.incoming';
  fs.mkdirSync(charTmp, { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    if (name.startsWith('characters/')) {
      fs.writeFileSync(path.join(charTmp, path.basename(name)), data);
    }
  }
  const charFinal = charactersDir();
  const charBak = charactersDir() + '.bak';
  if (fs.existsSync(charBak)) fs.rmSync(charBak, { recursive: true, force: true });
  if (fs.existsSync(charFinal)) fs.renameSync(charFinal, charBak);
  fs.renameSync(charTmp, charFinal);

  const dbFinal = dbPath();
  const dbBak = dbPath() + '.bak';
  sqlite.close();
  if (fs.existsSync(dbBak)) fs.unlinkSync(dbBak);
  if (fs.existsSync(dbFinal)) fs.renameSync(dbFinal, dbBak);
  fs.renameSync(tmpDb, dbFinal);
  console.log('Snapshot applied — restart recommended to reopen DB');
}
