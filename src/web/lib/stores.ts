import { writable } from 'svelte/store';
import type { Character, ProfileState, FilterTri } from './api';

export const characters = writable<Character[]>([]);
export const profile = writable<ProfileState>({ layout: [], marks: {}, skins: {} });
export const user = writable<{ id: string; email: string } | null>(null);
export const oidcEnabled = writable(false);
export const toast = writable<{ text: string; kind: 'ok' | 'error' } | null>(null);
export const readOnly = writable(false);
export const shareMode = writable<'none' | 'snapshot' | 'user'>('none');
export const shareId = writable<string | null>(null);
export const shareUserId = writable<string | null>(null);
export const isAdmin = writable(false);

export type Filters = {
  mastery: Record<string, FilterTri>;
  rarity: Record<string, FilterTri>;
  class: Record<string, FilterTri>;
};

const defaultFilters = (): Filters => ({
  mastery: { e0: 'neutral', e2: 'neutral', m3: 'neutral', m6: 'neutral', m9: 'neutral' },
  rarity: { '2': 'neutral', '3': 'neutral', '4': 'neutral', '5': 'neutral', '6': 'neutral' },
  class: {
    Caster: 'neutral',
    Defender: 'neutral',
    Guard: 'neutral',
    Medic: 'neutral',
    Sniper: 'neutral',
    Specialist: 'neutral',
    Supporter: 'neutral',
    Vanguard: 'neutral',
  },
});

function loadFilters(): Filters {
  try {
    const raw = localStorage.getItem('arkFilters');
    if (raw) return { ...defaultFilters(), ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return defaultFilters();
}

export const filters = writable<Filters>(loadFilters());
filters.subscribe((f) => {
  try {
    localStorage.setItem('arkFilters', JSON.stringify(f));
  } catch {
    /* ignore */
  }
});

export function showToast(text: string, kind: 'ok' | 'error' = 'ok') {
  toast.set({ text, kind });
  setTimeout(() => toast.set(null), 2800);
}

export const guessMode = writable(false);

function guessKey(): string {
  return `arkGuesses:${location.pathname}${location.search}`;
}

function loadGuesses(): Set<string> {
  try {
    const raw = sessionStorage.getItem(guessKey());
    if (raw) return new Set(JSON.parse(raw) as string[]);
  } catch {
    /* ignore */
  }
  return new Set();
}

function saveGuesses(ids: Set<string>) {
  try {
    sessionStorage.setItem(guessKey(), JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export const guessedIds = writable<Set<string>>(typeof window !== 'undefined' ? loadGuesses() : new Set());

export function toggleGuess(id: string) {
  guessedIds.update((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    saveGuesses(next);
    return next;
  });
}

export function clearGuesses() {
  const empty = new Set<string>();
  saveGuesses(empty);
  guessedIds.set(empty);
}
