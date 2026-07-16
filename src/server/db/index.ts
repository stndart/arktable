import fs from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { config, dbPath } from '../config.js';

fs.mkdirSync(config.dataDir, { recursive: true });

const sqlite = new Database(dbPath());
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

export const db = drizzle(sqlite, { schema });
export { sqlite };

const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  password_algo TEXT,
  oidc_sub TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  layout TEXT NOT NULL DEFAULT '[]',
  marks TEXT NOT NULL DEFAULT '{}',
  skins TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  layout TEXT NOT NULL DEFAULT '[]',
  marks TEXT NOT NULL DEFAULT '{}',
  skins TEXT NOT NULL DEFAULT '{}',
  parent TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  class TEXT NOT NULL,
  subclass TEXT NOT NULL DEFAULT '',
  rarity TEXT NOT NULL,
  skins TEXT NOT NULL DEFAULT '{}',
  created_at TEXT,
  modified_at TEXT
);

CREATE TABLE IF NOT EXISTS class_subclasses (
  class_name TEXT PRIMARY KEY,
  subclasses TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
`;

export function migrate() {
  sqlite.exec(MIGRATION_SQL);
}
