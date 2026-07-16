import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
  algo: string | null | undefined,
): Promise<{ ok: boolean; upgradeToScrypt?: string }> {
  if (!stored) return { ok: false };

  if (algo === 'sha256' || (!algo && /^[a-f0-9]{64}$/i.test(stored))) {
    const hash = crypto.createHash('sha256').update(password).digest('hex');
    const a = Buffer.from(hash);
    const b = Buffer.from(stored.toLowerCase());
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!ok) return { ok: false };
    const upgradeToScrypt = await hashPassword(password);
    return { ok: true, upgradeToScrypt };
  }

  const parts = stored.split('$');
  if (parts[0] !== 'scrypt' || parts.length !== 3) return { ok: false };
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const derived = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
    return { ok: false };
  }
  return { ok: true };
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}
