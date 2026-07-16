<script lang="ts">
  import { filters } from '../lib/stores';
  import { cycleTri, type FilterTri } from '../lib/api';

  const mastery = [
    ['e0', 'E0'],
    ['e2', 'E2'],
    ['m3', 'M3'],
    ['m6', 'M6'],
    ['m9', 'M9'],
  ] as const;
  const rarities = ['2', '3', '4', '5', '6'];
  const classes = [
    'Caster',
    'Defender',
    'Guard',
    'Medic',
    'Sniper',
    'Specialist',
    'Supporter',
    'Vanguard',
  ];

  function set(group: 'mastery' | 'rarity' | 'class', key: string) {
    filters.update((f) => {
      const next = structuredClone(f);
      next[group][key] = cycleTri(next[group][key] as FilterTri);
      return next;
    });
  }

  function reset() {
    filters.set({
      mastery: { e0: 'neutral', e2: 'neutral', m3: 'neutral', m6: 'neutral', m9: 'neutral' },
      rarity: { '2': 'neutral', '3': 'neutral', '4': 'neutral', '5': 'neutral', '6': 'neutral' },
      class: Object.fromEntries(classes.map((c) => [c, 'neutral'])) as Record<string, FilterTri>,
    });
  }
</script>

<aside class="filters">
  <div class="row">
    <span class="label">Mastery</span>
    {#each mastery as [k, label]}
      <button type="button" class={$filters.mastery[k]} onclick={() => set('mastery', k)}>{label}</button>
    {/each}
  </div>
  <div class="row">
    <span class="label">Rarity</span>
    {#each rarities as r}
      <button type="button" class={$filters.rarity[r]} onclick={() => set('rarity', r)}>{r}★</button>
    {/each}
  </div>
  <div class="row wrap">
    <span class="label">Class</span>
    {#each classes as c}
      <button type="button" class={$filters.class[c]} onclick={() => set('class', c)}>{c}</button>
    {/each}
    <button type="button" class="ghost" onclick={reset}>Reset</button>
  </div>
</aside>

<style>
  .filters {
    padding: 0.75rem 1.25rem;
    border-bottom: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    background: color-mix(in srgb, var(--bg1) 92%, transparent);
    backdrop-filter: blur(8px);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .label {
    color: var(--muted);
    font-size: 0.8rem;
    min-width: 4.2rem;
  }
  button {
    font-size: 0.8rem;
    padding: 0.3rem 0.55rem;
  }
  button.forced {
    background: var(--accent-dim);
    border-color: var(--accent);
    color: #04120f;
  }
  button.discarded {
    opacity: 0.35;
    text-decoration: line-through;
  }
</style>
