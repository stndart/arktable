export function basePath(): string {
  const w = window as unknown as { __ARK_BASE__?: string };
  if (typeof w.__ARK_BASE__ === 'string') return w.__ARK_BASE__;
  return '';
}

export function url(path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${basePath()}${p}`;
}

export async function api<T = unknown>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url(path), {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = j.error || msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type Character = {
  id: string;
  name: string;
  class: string;
  subclass: string;
  rarity: string;
  skins: { default: string; alternates: string[] };
};

export type Mark = { checks: boolean; circles: number };
export type ProfileState = {
  layout: string[];
  marks: Record<string, Mark>;
  skins: Record<string, string>;
};

export type FilterTri = 'neutral' | 'forced' | 'discarded';

export function masteryOf(m?: Mark): string {
  if (!m) return 'e0';
  if (m.circles >= 3) return 'm9';
  if (m.circles === 2) return 'm6';
  if (m.circles === 1) return 'm3';
  if (m.checks) return 'e2';
  return 'e0';
}

export function cycleTri(v: FilterTri): FilterTri {
  if (v === 'neutral') return 'forced';
  if (v === 'forced') return 'discarded';
  return 'neutral';
}
