<script lang="ts">
  import { characters, profile } from '../lib/stores';
  import { url, type ProfileState } from '../lib/api';

  let {
    onClose,
    onPersist,
  }: {
    onClose: () => void;
    onPersist: (s: ProfileState) => void | Promise<void>;
  } = $props();

  let q = $state('');

  function available() {
    const on = new Set($profile.layout);
    return $characters
      .filter((c) => !on.has(c.id))
      .filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.id.includes(q.toLowerCase()));
  }

  function add(id: string) {
    onPersist({ ...$profile, layout: [...$profile.layout, id] });
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div class="modal wide" role="dialog" onclick={(e) => e.stopPropagation()}>
    <h2>Add characters</h2>
    <input placeholder="Search…" bind:value={q} />
    <div class="list">
      {#each available() as c}
        <button type="button" class="item" onclick={() => add(c.id)}>
          <img src={url(`/characters/${c.skins.default}`)} alt="" width="48" height="48" />
          <span>{c.name}</span>
          <span class="meta">{c.class} · {c.rarity}★</span>
        </button>
      {/each}
    </div>
  </div>
</div>

<style>
  .wide { width: min(560px, 100%); }
  h2 { margin: 0 0 0.75rem; font-family: Outfit, sans-serif; }
  input { width: 100%; margin-bottom: 0.75rem; }
  .list {
    max-height: 55vh;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .item {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    gap: 0.65rem;
    align-items: center;
    text-align: left;
  }
  .item img { border-radius: 4px; object-fit: cover; }
  .meta { color: var(--muted); font-size: 0.8rem; }
</style>
