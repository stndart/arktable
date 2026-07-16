import path from 'node:path';
import fs from 'node:fs';
import { config as loadEnv } from 'dotenv';

loadEnv();
const systemEnv = '/etc/arktable/config.env';
if (fs.existsSync(systemEnv)) {
  loadEnv({ path: systemEnv, override: true });
}

function normalizeBasePath(raw: string | undefined): string {
  if (!raw || raw === '/') return '';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  return withSlash.replace(/\/+$/, '');
}

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  basePath: normalizeBasePath(process.env.BASE_PATH),
  publicOrigin: (process.env.PUBLIC_ORIGIN || 'http://localhost:3000').replace(/\/+$/, ''),
  dataDir: path.resolve(process.env.DATA_DIR || './data'),
  sessionSecret: process.env.SESSION_SECRET || 'dev-insecure-secret',
  adminPath: (process.env.ADMIN_PATH || 'x7k9m2admin').replace(/^\/+|\/+$/g, ''),
  adminToken: process.env.ADMIN_TOKEN || 'change-me-admin-token',
  oidc: {
    enabled: process.env.OIDC_ENABLED === 'true',
    issuer: process.env.OIDC_ISSUER || '',
    clientId: process.env.OIDC_CLIENT_ID || '',
    clientSecret: process.env.OIDC_CLIENT_SECRET || '',
    publicClient: process.env.OIDC_PUBLIC_CLIENT !== 'false',
  },
  backup: {
    enabled: process.env.BACKUP_ENABLED === 'true',
    ip: process.env.BACKUP_IP || '',
    host: process.env.BACKUP_HOST || '',
    user: process.env.BACKUP_USER || '',
    password: process.env.BACKUP_PASSWORD || '',
    cron: process.env.BACKUP_CRON || '0 3 * * *',
  },
};

export function withBase(p: string): string {
  const pathPart = p.startsWith('/') ? p : `/${p}`;
  return `${config.basePath}${pathPart}`;
}

export function dbPath(): string {
  return path.join(config.dataDir, 'arktable.sqlite');
}

export function charactersDir(): string {
  return path.join(config.dataDir, 'characters');
}

export function uploadsDir(): string {
  return path.join(config.dataDir, 'uploads');
}
