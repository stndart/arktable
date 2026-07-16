#!/usr/bin/env tsx
/**
 * One-shot import from an arktable-data (or old data/) directory.
 * Usage: npm run import -- /path/to/arktable-data
 *    or: npm run import -- --git git@github.com:stndart/arktable-data.git
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { config as loadEnv } from 'dotenv';
import { eq } from 'drizzle-orm';
import { config, charactersDir } from '../src/server/config.js';
import { db, migrate } from '../src/server/db/index.js';
import { characters, classSubclasses, profiles, users } from '../src/server/db/schema.js';
import { nowIso } from '../src/server/lib/crypto.js';

loadEnv();
migrate();

const args = process.argv.slice(2);
let dataRoot = args.find((a) => !a.startsWith('--')) || '';

if (args.includes('--git')) {
  const url = args[args.indexOf('--git') + 1];
  if (!url) {
    console.error('--git requires a URL');
    process.exit(1);
  }
  const tmp = path.join(config.dataDir, '_import_clone');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Cloning', url);
  execSync(`git clone --depth 1 "${url}" "${tmp}"`, { stdio: 'inherit' });
  dataRoot = tmp;
}

if (!dataRoot || !fs.existsSync(dataRoot)) {
  console.error('Usage: npm run import -- <path-to-arktable-data>');
  console.error('   or: npm run import -- --git <repo-url>');
  if (dataRoot) {
    console.error(`Path not found or not readable by this user: ${dataRoot}`);
  }
  process.exit(1);
}

dataRoot = path.resolve(dataRoot);
console.log('Importing from', dataRoot);

let charsImported = 0;
let usersImported = 0;
let profilesImported = 0;
let pngsCopied = 0;

// characters.json
const charFile = [
  path.join(dataRoot, 'common', 'characters.json'),
  path.join(dataRoot, 'characters.json'),
].find((p) => fs.existsSync(p));

if (charFile) {
  const raw = JSON.parse(fs.readFileSync(charFile, 'utf8'));
  const list = raw.characters || raw;
  for (const ch of list) {
    const skins = ch.skins || {
      default: ch.image || `${ch.id}.png`,
      alternates: [],
    };
    const existing = db.select().from(characters).where(eq(characters.id, ch.id)).get();
    const row = {
      id: ch.id,
      name: ch.name,
      class: ch.class,
      subclass: ch.subclass || '',
      rarity: String(ch.rarity),
      skins: JSON.stringify(skins),
      createdAt: ch.meta?.created || nowIso(),
      modifiedAt: ch.meta?.modified || nowIso(),
    };
    if (existing) db.update(characters).set(row).where(eq(characters.id, ch.id)).run();
    else db.insert(characters).values(row).run();
    charsImported++;
  }
  console.log(`Characters: ${charsImported}`);
} else {
  console.warn('No characters.json found — skipped');
}

// classes.json
const classFile = [
  path.join(dataRoot, 'common', 'classes.json'),
  path.join(dataRoot, 'classes.json'),
].find((p) => fs.existsSync(p));

if (classFile) {
  const map = JSON.parse(fs.readFileSync(classFile, 'utf8')) as Record<string, string[]>;
  for (const [className, subclasses] of Object.entries(map)) {
    const existing = db
      .select()
      .from(classSubclasses)
      .where(eq(classSubclasses.className, className))
      .get();
    if (existing) {
      db.update(classSubclasses)
        .set({ subclasses: JSON.stringify(subclasses) })
        .where(eq(classSubclasses.className, className))
        .run();
    } else {
      db.insert(classSubclasses)
        .values({ className, subclasses: JSON.stringify(subclasses) })
        .run();
    }
  }
  console.log(`Classes: ${Object.keys(map).length}`);
}

// PNGs
const pngDir = [
  path.join(dataRoot, 'characters'),
  path.join(dataRoot, 'imgs'),
].find((p) => fs.existsSync(p));

if (pngDir) {
  fs.mkdirSync(charactersDir(), { recursive: true });
  for (const f of fs.readdirSync(pngDir)) {
    if (!f.toLowerCase().endsWith('.png')) continue;
    fs.copyFileSync(path.join(pngDir, f), path.join(charactersDir(), f));
    pngsCopied++;
  }
  console.log(`PNGs copied: ${pngsCopied}`);
} else {
  console.warn('No characters/ PNG dir — skipped');
}

// users.json
const usersFile = path.join(dataRoot, 'users.json');
if (fs.existsSync(usersFile)) {
  const list = JSON.parse(fs.readFileSync(usersFile, 'utf8')) as Array<{
    id: string;
    email: string;
    password: string;
    createdAt?: string;
  }>;
  for (const u of list) {
    const existing = db.select().from(users).where(eq(users.id, u.id)).get();
    const row = {
      id: u.id,
      email: u.email.toLowerCase(),
      passwordHash: u.password,
      passwordAlgo: 'sha256',
      oidcSub: null as string | null,
      createdAt: u.createdAt || nowIso(),
    };
    if (existing) {
      db.update(users).set(row).where(eq(users.id, u.id)).run();
    } else {
      // email unique conflict?
      const byEmail = db.select().from(users).where(eq(users.email, row.email)).get();
      if (byEmail) {
        console.warn(`Skip user ${u.email} — email exists with different id`);
        continue;
      }
      db.insert(users).values(row).run();
    }
    usersImported++;
  }
  console.log(`Users: ${usersImported}`);
}

// profiles
const profileDir = path.join(dataRoot, 'profiles');
if (fs.existsSync(profileDir)) {
  for (const f of fs.readdirSync(profileDir)) {
    if (!f.endsWith('.json') || f === 'default.json') continue;
    const userId = f.replace(/\.json$/, '');
    const userExists = db.select().from(users).where(eq(users.id, userId)).get();
    if (!userExists) {
      console.warn(`Skip profile ${f} — no user`);
      continue;
    }
    const data = JSON.parse(fs.readFileSync(path.join(profileDir, f), 'utf8'));
    const row = {
      userId,
      layout: JSON.stringify(data.layout || []),
      marks: JSON.stringify(data.marks || {}),
      skins: JSON.stringify(data.skins || {}),
      updatedAt: nowIso(),
    };
    const existing = db.select().from(profiles).where(eq(profiles.userId, userId)).get();
    if (existing) db.update(profiles).set(row).where(eq(profiles.userId, userId)).run();
    else db.insert(profiles).values(row).run();
    profilesImported++;
  }
  console.log(`Profiles: ${profilesImported}`);
}

console.log('\nImport complete. Start the app with: npm run dev');
