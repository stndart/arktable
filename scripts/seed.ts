/**
 * Seed minimal catalog for local/e2e when no import has been run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { eq } from 'drizzle-orm';
import { config, charactersDir } from '../src/server/config.js';
import { db, migrate } from '../src/server/db/index.js';
import { characters, classSubclasses } from '../src/server/db/schema.js';
import { nowIso } from '../src/server/lib/crypto.js';

loadEnv();
migrate();

const now = nowIso();
const seed = [
  {
    id: 'wisadel',
    name: 'Wisadel',
    class: 'Sniper',
    subclass: 'Ambusher',
    rarity: '6',
    skins: { default: 'wisadel.png', alternates: [] as string[] },
  },
  {
    id: 'schwarz',
    name: 'Schwarz',
    class: 'Sniper',
    subclass: 'Heavyshooter',
    rarity: '6',
    skins: { default: 'schwarz.png', alternates: [] as string[] },
  },
];

for (const ch of seed) {
  const existing = db.select().from(characters).where(eq(characters.id, ch.id)).get();
  const row = {
    ...ch,
    skins: JSON.stringify(ch.skins),
    createdAt: now,
    modifiedAt: now,
  };
  if (existing) db.update(characters).set(row).where(eq(characters.id, ch.id)).run();
  else db.insert(characters).values(row).run();
}

const classes = {
  Sniper: ['Ambusher', 'Heavyshooter', 'Marksman'],
  Guard: ['Dreadnought', 'Lord'],
  Caster: ['Core', 'Splash'],
  Defender: ['Protector'],
  Medic: ['Single'],
  Specialist: ['Executor'],
  Supporter: ['DecelBinder'],
  Vanguard: ['Pioneer'],
};
for (const [className, subclasses] of Object.entries(classes)) {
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

// Tiny placeholder PNGs (1x1) if missing — real cards come from import
fs.mkdirSync(charactersDir(), { recursive: true });
const png1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
for (const ch of seed) {
  const p = path.join(charactersDir(), ch.skins.default);
  if (!fs.existsSync(p)) fs.writeFileSync(p, png1x1);
}

console.log('Seeded characters + placeholder PNGs into', config.dataDir);
