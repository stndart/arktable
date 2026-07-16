import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { config as loadEnv } from 'dotenv';
import { zipSync, unzipSync } from './zip.js';

loadEnv();

const port = Number(process.env.BACKUP_PORT || 3099);
const dataDir = path.resolve(process.env.BACKUP_DATA_DIR || './backup-data');
const user = process.env.BACKUP_AUTH_USER || 'instance1';
const password = process.env.BACKUP_AUTH_PASSWORD || 'change-me';

fs.mkdirSync(dataDir, { recursive: true });

const SNAP = path.join(dataDir, 'latest.zip');
const META = path.join(dataDir, 'meta.json');

type Meta = { epoch: number; users_hash: string; catalog_hash: string };

function readMeta(): Meta {
  if (!fs.existsSync(META)) return { epoch: 0, users_hash: '', catalog_hash: '' };
  return JSON.parse(fs.readFileSync(META, 'utf8'));
}

function writeMeta(m: Meta) {
  fs.writeFileSync(META, JSON.stringify(m, null, 2));
}

const app = new Hono();
app.use(
  '/v1/*',
  basicAuth({
    username: user,
    password,
  }),
);

app.get('/v1/status', (c) => c.json(readMeta()));

app.get('/v1/snapshot', (c) => {
  if (!fs.existsSync(SNAP)) return c.text('No snapshot', 404);
  const data = fs.readFileSync(SNAP);
  return c.body(data, 200, { 'Content-Type': 'application/zip' });
});

app.put('/v1/snapshot', async (c) => {
  const epoch = Number(c.req.header('x-epoch') || 0);
  const meta = readMeta();
  const force = c.req.query('force') === '1';
  if (!force && epoch < meta.epoch) {
    return c.json({ error: 'stale', remoteEpoch: meta.epoch }, 409);
  }
  const buf = Buffer.from(await c.req.arrayBuffer());
  // Validate zip
  const files = unzipSync(buf);
  if (!files['arktable.sqlite']) return c.json({ error: 'invalid snapshot' }, 400);
  let catalogHash = '';
  try {
    const man = JSON.parse(files['manifest.json']?.toString('utf8') || '{}');
    catalogHash = man.catalogHash || '';
  } catch {
    /* ignore */
  }
  fs.writeFileSync(SNAP, buf);
  writeMeta({ epoch, users_hash: '', catalog_hash: catalogHash });
  // Keep a copy expanded for inspection
  const expand = path.join(dataDir, 'latest');
  fs.mkdirSync(expand, { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    const out = path.join(expand, name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
  }
  return c.json({ ok: true, epoch });
});

app.get('/health', (c) => c.json({ ok: true, service: 'arktable-backup' }));

console.log(`Backup server on :${port} (basic auth user=${user})`);
serve({ fetch: app.fetch, port });
