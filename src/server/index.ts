import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import cron from 'node-cron';
import { config, charactersDir, withBase } from './config.js';
import { migrate } from './db/index.js';
import { sessionMiddleware, type AppVariables, adminPathSegment } from './auth/session.js';
import { authRoutes } from './auth/routes.js';
import { api } from './routes/api.js';
import { shareRoutes } from './routes/share.js';
import { adminRoutes } from './routes/admin.js';
import { runSync } from './sync/client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = process.cwd();

migrate();
fs.mkdirSync(charactersDir(), { recursive: true });

const app = new Hono<{ Variables: AppVariables }>();

app.use('*', sessionMiddleware);

const mounted = new Hono<{ Variables: AppVariables }>();

mounted.route('/api', api);
mounted.route('/api', shareRoutes);
mounted.route('/auth', authRoutes);
mounted.route('/admin/api', adminRoutes);

mounted.get('/characters/*', async (c) => {
  const rel = c.req.path.replace(/^\/characters\/?/, '');
  const filePath = path.join(charactersDir(), decodeURIComponent(rel));
  if (!filePath.startsWith(charactersDir()) || !fs.existsSync(filePath)) {
    return c.notFound();
  }
  const data = fs.readFileSync(filePath);
  return c.body(data, 200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
});

function injectBase(html: string): string {
  const base = config.basePath || '';
  const baseHref = `${base}/`.replace(/\/{2,}/g, '/'); // "/" or "/arktable/"
  const absBase = baseHref === '//' ? '/' : baseHref;
  let out = html;
  // Absolute asset URLs so /shared/:id does not resolve ./assets relative to /shared/
  out = out.replace(/(src|href)="\.\/assets\//g, `$1="${absBase}assets/`);
  out = out.replace(/(src|href)="\/assets\//g, `$1="${absBase}assets/`);
  const inject = `<base href="${absBase}"><script>window.__ARK_BASE__=${JSON.stringify(base)};</script>`;
  if (out.includes('</head>')) return out.replace('</head>', `${inject}</head>`);
  return inject + out;
}

function spaHtml(): string | null {
  const candidates = [
    path.join(rootDir, 'dist/web/index.html'),
    path.join(rootDir, 'src/web/index.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return injectBase(fs.readFileSync(p, 'utf8'));
  }
  return null;
}

mounted.get(`/${adminPathSegment()}`, (c) => {
  const token = c.req.query('token');
  if (token !== config.adminToken) {
    return c.text('Not found', 404);
  }
  const html = spaHtml();
  if (!html) return c.text('Admin UI not built. Run npm run build / npm run dev:web', 503);
  // Admin is the same SPA; hash/query handles mode via path detection on client
  return c.html(html.replace('<body', '<body data-admin="1"'));
});

mounted.get('/shared/*', (c) => {
  const html = spaHtml();
  if (!html) return c.text('UI not built', 503);
  return c.html(html);
});

mounted.get('/assets/*', async (c, next) => {
  const webRoot = path.join(rootDir, 'dist/web');
  if (!fs.existsSync(webRoot)) return c.notFound();
  return serveStatic({ root: './dist/web' })(c, next);
});

mounted.get('/*', async (c, next) => {
  if (c.req.path.startsWith('/api') || c.req.path.startsWith('/auth')) {
    return c.notFound();
  }
  const assetRel = c.req.path.replace(/^\//, '');
  const assetPath = path.join(rootDir, 'dist/web', assetRel);
  if (fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
    return serveStatic({ root: './dist/web' })(c, next);
  }
  const html = spaHtml();
  if (!html) {
    return c.html(`<!doctype html><html><head><meta charset="utf-8"><title>Arktable</title>
      <script>window.__ARK_BASE__=${JSON.stringify(config.basePath || '')}</script>
      </head><body><p>Dev mode: run <code>npm run dev:web</code> and open Vite, or <code>npm run build</code>.</p>
      <p>API health: <a href="${withBase('/api/health')}">${withBase('/api/health')}</a></p></body></html>`);
  }
  return c.html(html);
});

if (config.basePath) {
  app.route(config.basePath, mounted);
  app.get('/', (c) => c.redirect(config.basePath + '/'));
} else {
  app.route('/', mounted);
}

if (config.backup.enabled) {
  cron.schedule(config.backup.cron, () => {
    runSync().catch((e) => console.error('Backup sync failed', e));
  });
  console.log(`Backup sync scheduled: ${config.backup.cron}`);
}

console.log(`Arktable listening on http://${config.host}:${config.port}${config.basePath || ''}`);
console.log(`OIDC: ${config.oidc.enabled ? config.oidc.issuer : 'disabled'}`);
const adminUrl = `http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port}${withBase('/' + adminPathSegment())}?token=${config.adminToken}`;
console.log(`Admin: ${adminUrl}`);

serve({ fetch: app.fetch, hostname: config.host, port: config.port });
