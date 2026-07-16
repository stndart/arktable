<script lang="ts">
  import { onMount } from 'svelte';
  import { characters } from '../lib/stores';
  import { url } from '../lib/api';

  let { id, onClose }: { id: string; onClose: () => void } = $props();

  onMount(() => {
    const t = setTimeout(onClose, 5000);
    return () => clearTimeout(t);
  });

  let ch = $derived($characters.find((c) => c.id === id));
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div class="lucky" role="dialog">
    {#if ch}
      <img src={url(`/characters/${ch.skins.default}`)} alt={ch.name} />
      <div class="name">{ch.name}</div>
    {/if}
  </div>
</div>

<style>
  .lucky {
    text-align: center;
    animation: pop 0.35s ease;
  }
  img {
    width: min(280px, 70vw);
    border-radius: 12px;
    border: 2px solid var(--accent);
    box-shadow: 0 16px 50px rgba(0,0,0,0.5);
  }
  .name {
    margin-top: 0.75rem;
    font-family: Outfit, sans-serif;
    font-size: 1.4rem;
    font-weight: 700;
  }
  @keyframes pop {
    from { transform: scale(0.85); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }
</style>
