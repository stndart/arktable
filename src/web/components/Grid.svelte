<script lang="ts">
  import { tick } from 'svelte';
  import {
    characters,
    profile,
    readOnly,
    filters,
    guessMode,
    guessedIds,
    toggleGuess,
  } from '../lib/stores';
  import { url, masteryOf, type ProfileState, type Mark } from '../lib/api';

  let {
    deleteMode = false,
    onPersist,
  }: {
    deleteMode?: boolean;
    onPersist: (s: ProfileState) => void | Promise<void>;
  } = $props();

  let menu = $state<{ id: string; x: number; y: number } | null>(null);
  let menuEl = $state<HTMLDivElement | null>(null);
  let dragId = $state<string | null>(null);
  let nameReveal = $state<string | null>(null);
  let touchTimer: ReturnType<typeof setTimeout> | null = null;
  let touchMoved = false;
  let longPressMenu = false;

  const MASTERY_CYCLE: Array<'e0' | 'e2' | 'm3' | 'm6' | 'm9'> = [
    'e0',
    'e2',
    'm3',
    'm6',
    'm9',
  ];

  function charMap() {
    return new Map($characters.map((c) => [c.id, c]));
  }

  function visible(): string[] {
    const f = $filters;
    const forcedM = Object.entries(f.mastery).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discM = Object.entries(f.mastery).filter(([, v]) => v === 'discarded').map(([k]) => k);
    const forcedR = Object.entries(f.rarity).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discR = Object.entries(f.rarity).filter(([, v]) => v === 'discarded').map(([k]) => k);
    const forcedC = Object.entries(f.class).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discC = Object.entries(f.class).filter(([, v]) => v === 'discarded').map(([k]) => k);
    const map = charMap();
    return $profile.layout.filter((id) => {
      const ch = map.get(id);
      if (!ch) return false;
      const m = masteryOf($profile.marks[id]);
      if (discM.includes(m)) return false;
      if (forcedM.length && !forcedM.includes(m)) return false;
      if (discR.includes(ch.rarity)) return false;
      if (forcedR.length && !forcedR.includes(ch.rarity)) return false;
      if (discC.includes(ch.class)) return false;
      if (forcedC.length && !forcedC.includes(ch.class)) return false;
      return true;
    });
  }

  function skinFile(id: string): string {
    const ch = charMap().get(id);
    if (!ch) return '';
    return $profile.skins[id] || ch.skins?.default || `${id}.png`;
  }

  function mark(id: string): Mark {
    return $profile.marks[id] || { checks: false, circles: 0 };
  }

  function markFromMastery(level: string): Mark {
    switch (level) {
      case 'e2':
        return { checks: true, circles: 0 };
      case 'm3':
        return { checks: true, circles: 1 };
      case 'm6':
        return { checks: true, circles: 2 };
      case 'm9':
        return { checks: true, circles: 3 };
      default:
        return { checks: false, circles: 0 };
    }
  }

  function update(id: string, next: Mark) {
    onPersist({
      ...$profile,
      marks: { ...$profile.marks, [id]: next },
    });
  }

  function cycleMastery(id: string) {
    if ($readOnly) return;
    const cur = masteryOf(mark(id));
    const i = MASTERY_CYCLE.indexOf(cur as (typeof MASTERY_CYCLE)[number]);
    const next = MASTERY_CYCLE[(i + 1) % MASTERY_CYCLE.length];
    update(id, markFromMastery(next));
  }

  function removeChar(id: string) {
    const state: ProfileState = {
      layout: $profile.layout.filter((x) => x !== id),
      marks: { ...$profile.marks },
      skins: { ...$profile.skins },
    };
    delete state.marks[id];
    delete state.skins[id];
    onPersist(state);
  }

  function setSkin(id: string, filename: string) {
    const ch = charMap().get(id);
    const state = { ...$profile, skins: { ...$profile.skins } };
    if (ch && filename === ch.skins.default) delete state.skins[id];
    else state.skins[id] = filename;
    onPersist(state);
    menu = null;
  }

  async function openMenu(id: string, x: number, y: number) {
    menu = { id, x, y };
    await tick();
    if (!menuEl) return;
    const rect = menuEl.getBoundingClientRect();
    const pad = 8;
    const nx = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const ny = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    menu = { id, x: nx, y: ny };
  }

  function onCardClick(id: string, e: MouseEvent) {
    if ($guessMode) {
      toggleGuess(id);
      return;
    }
    if ($readOnly) {
      nameReveal = nameReveal === id ? null : id;
      return;
    }
    if (deleteMode) {
      removeChar(id);
      return;
    }
    if (window.matchMedia('(pointer: coarse)').matches) {
      if (longPressMenu) {
        longPressMenu = false;
        return;
      }
      openMenu(id, e.clientX, e.clientY);
      return;
    }
    cycleMastery(id);
  }

  function onContext(id: string, e: MouseEvent) {
    e.preventDefault();
    if ($guessMode || $readOnly) return;
    openMenu(id, e.clientX, e.clientY);
  }

  function onDragStart(id: string) {
    if ($readOnly || deleteMode || $guessMode) return;
    dragId = id;
  }

  function onDrop(targetId: string) {
    if (!dragId || dragId === targetId || $readOnly) return;
    const layout = [...$profile.layout];
    const from = layout.indexOf(dragId);
    const to = layout.indexOf(targetId);
    if (from < 0 || to < 0) return;
    layout.splice(from, 1);
    layout.splice(to, 0, dragId);
    dragId = null;
    onPersist({ ...$profile, layout });
  }
</script>

<div class="grid">
  {#each visible() as id (id)}
    {@const ch = charMap().get(id)}
    {@const m = mark(id)}
    {@const guessed = $guessedIds.has(id)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="card"
      class:delete={deleteMode}
      class:guessed
      class:show-name={nameReveal === id}
      draggable={!$readOnly && !deleteMode && !$guessMode}
      ondragstart={() => onDragStart(id)}
      ondragover={(e) => e.preventDefault()}
      ondrop={() => onDrop(id)}
      onclick={(e) => onCardClick(id, e)}
      oncontextmenu={(e) => onContext(id, e)}
      onmouseenter={() => {
        if (!window.matchMedia('(pointer: coarse)').matches) nameReveal = id;
      }}
      onmouseleave={() => {
        if (!window.matchMedia('(pointer: coarse)').matches) nameReveal = null;
      }}
      ontouchstart={(e) => {
        touchMoved = false;
        longPressMenu = false;
        if ($guessMode || $readOnly || deleteMode) return;
        const t0 = e.touches[0];
        touchTimer = setTimeout(() => {
          if (touchMoved) return;
          longPressMenu = true;
          // Long-press reveals name; drag still via HTML5 on some devices —
          // also open skins menu if they hold longer? Name reveal for accessibility:
          nameReveal = id;
        }, 380);
        void t0;
      }}
      ontouchmove={() => {
        touchMoved = true;
        if (touchTimer) clearTimeout(touchTimer);
      }}
      ontouchend={() => {
        if (touchTimer) clearTimeout(touchTimer);
      }}
      title={ch?.name || id}
      aria-label={ch?.name || id}
    >
      <img src={url(`/characters/${skinFile(id)}`)} alt={ch?.name || id} width="258" height="258" />
      {#if m.checks || m.circles > 0}
        <div class="check" aria-hidden="true">✓</div>
      {/if}
      {#if m.circles > 0}
        <div class="circles" data-n={m.circles} aria-hidden="true">
          {#each Array(m.circles) as _, i}
            <span class="circle" data-i={i}></span>
          {/each}
        </div>
      {/if}
      {#if guessed}
        <div class="guess-veil" aria-hidden="true"></div>
      {/if}
      <div class="meta">{ch?.name || id}</div>
    </div>
  {/each}
</div>

{#if menu}
  {@const ch = charMap().get(menu.id)}
  {@const skins = [ch?.skins.default, ...(ch?.skins.alternates || [])].filter(Boolean) as string[]}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="menu-backdrop" onclick={() => (menu = null)}>
    <div
      class="menu"
      bind:this={menuEl}
      style="left:{menu.x}px;top:{menu.y}px"
      onclick={(e) => e.stopPropagation()}
    >
      <button type="button" onclick={() => { cycleMastery(menu!.id); menu = null; }}>
        Cycle mastery ({masteryOf(mark(menu.id)).toUpperCase()} →)
      </button>
      {#if skins.length > 1}
        <div class="sep">Skins</div>
        <div class="skin-row">
          {#each skins as s}
            <button
              type="button"
              class="skin-thumb"
              class:selected={skinFile(menu.id) === s}
              onclick={() => setSkin(menu!.id, s)}
              title={s}
            >
              <img src={url(`/characters/${s}`)} alt="" />
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, var(--card-size));
    justify-content: center;
    gap: 0.65rem;
    padding: 1rem 1.25rem 2rem;
  }
  @media (max-width: 479px) {
    .grid {
      grid-template-columns: repeat(4, 1fr);
      gap: 0.4rem;
      padding: 0.75rem;
    }
  }
  .card {
    position: relative;
    width: 100%;
    max-width: var(--card-size);
    aspect-ratio: 1;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--bg2);
    cursor: pointer;
    user-select: none;
    touch-action: manipulation;
    justify-self: center;
  }
  @media (max-width: 479px) {
    .card { max-width: none; }
  }
  .card.delete { outline: 2px solid var(--danger); }
  .card.guessed img { filter: saturate(0.35) brightness(0.55); }
  .card img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .check {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    /* % in font-size is relative to parent font, not card — use card-size */
    font-size: calc(var(--card-size) * 0.65);
    font-weight: 800;
    line-height: 1;
    color: #7dffc8;
    text-shadow: 0 2px 10px rgba(0,0,0,0.85);
    pointer-events: none;
    background: rgba(10, 30, 24, 0.12);
    z-index: 2;
  }
  @media (max-width: 479px) {
    .check {
      font-size: min(42vw / 4, 3.2rem);
    }
  }
  /* Legacy-style: full-card stacked overlays, badge sits top-left */
  .circles {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 3;
  }
  .circle {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background-repeat: no-repeat;
    background-position: top left;
    background-size: 42% auto;
  }
  .circle[data-i='0'] {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='22' cy='22' r='16' fill='%23ffd36a' stroke='%23000' stroke-opacity='0.45' stroke-width='3'/%3E%3C/svg%3E");
  }
  .circle[data-i='1'] {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='22' cy='22' r='16' fill='%23ff9f43' stroke='%23000' stroke-opacity='0.45' stroke-width='3'/%3E%3C/svg%3E");
  }
  .circle[data-i='2'] {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='22' cy='22' r='16' fill='%23ff6b4a' stroke='%23000' stroke-opacity='0.45' stroke-width='3'/%3E%3C/svg%3E");
  }
  .guess-veil {
    position: absolute;
    inset: 0;
    background: rgba(4, 10, 14, 0.45);
    z-index: 4;
    pointer-events: none;
  }
  .meta {
    position: absolute;
    left: 0; right: 0; bottom: 0;
    max-height: 42%;
    padding: 1.6rem 0.45rem 0.4rem;
    font-size: clamp(0.72rem, 11%, 0.95rem);
    font-weight: 600;
    line-height: 1.2;
    color: #f4f8fc;
    background: linear-gradient(transparent, rgba(0,0,0,0.92) 40%);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    word-break: break-word;
    opacity: 0;
    transform: translateY(6px);
    transition: opacity 0.18s ease, transform 0.18s ease;
    pointer-events: none;
    z-index: 5;
  }
  .card:hover .meta,
  .card.show-name .meta {
    opacity: 1;
    transform: translateY(0);
  }
  .menu-backdrop { position: fixed; inset: 0; z-index: 40; }
  .menu {
    position: fixed;
    background: var(--bg1);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 0.45rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 160px;
    max-width: min(280px, calc(100vw - 16px));
    max-height: 70vh;
    overflow: auto;
  }
  .menu button { text-align: left; }
  .sep { color: var(--muted); font-size: 0.75rem; padding: 0.15rem 0.25rem; }
  .skin-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .skin-thumb {
    padding: 0;
    width: 56px;
    height: 56px;
    overflow: hidden;
    border-radius: 6px;
  }
  .skin-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .skin-thumb.selected {
    outline: 2px solid var(--accent);
  }
</style>
