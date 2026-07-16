export type CharacterSkins = {
  default: string;
  alternates: string[];
};

export type Character = {
  id: string;
  name: string;
  class: string;
  subclass: string;
  rarity: string;
  skins: CharacterSkins;
  meta?: { created?: string; modified?: string };
};

export type Mark = {
  checks: boolean;
  circles: number;
};

export type ProfileState = {
  layout: string[];
  marks: Record<string, Mark>;
  skins: Record<string, string>;
};

export function emptyProfile(): ProfileState {
  return { layout: [], marks: {}, skins: {} };
}

export function parseProfile(row: {
  layout: string;
  marks: string;
  skins: string;
}): ProfileState {
  return {
    layout: JSON.parse(row.layout || '[]'),
    marks: JSON.parse(row.marks || '{}'),
    skins: JSON.parse(row.skins || '{}'),
  };
}

export function masteryOf(mark: Mark | undefined): 'e0' | 'e2' | 'm3' | 'm6' | 'm9' {
  if (!mark) return 'e0';
  if (mark.circles >= 3) return 'm9';
  if (mark.circles === 2) return 'm6';
  if (mark.circles === 1) return 'm3';
  if (mark.checks) return 'e2';
  return 'e0';
}
