<script lang="ts">
  import { api, url } from '../lib/api';
  import { profile, user, showToast } from '../lib/stores';

  let { onClose }: { onClose: () => void } = $props();
  let link = $state('');

  async function snapshot(edit: boolean) {
    const res = await api<{ shareId: string }>('/api/share', {
      method: 'POST',
      body: JSON.stringify($profile),
    });
    const q = edit ? '?edit=true' : '';
    link = `${location.origin}${url(`/shared/${res.shareId}`)}${q}`;
    await navigator.clipboard.writeText(link).catch(() => undefined);
    showToast('Snapshot link copied');
  }

  function persistent(edit: boolean) {
    if (!$user) {
      showToast('Login for persistent links', 'error');
      return;
    }
    const q = edit ? '?edit=true' : '';
    link = `${location.origin}${url(`/shared/user/${$user.id}`)}${q}`;
    navigator.clipboard.writeText(link).catch(() => undefined);
    showToast('Persistent link copied');
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div class="modal" role="dialog" onclick={(e) => e.stopPropagation()}>
    <h2>Share</h2>
    <p class="hint">Copy a link for the guesser. Editable links allow remote changes.</p>
    <div class="stack">
      <button type="button" onclick={() => snapshot(false)}>Snapshot (read-only)</button>
      <button type="button" onclick={() => snapshot(true)}>Snapshot (editable)</button>
      {#if $user}
        <button type="button" class="primary" onclick={() => persistent(false)}>Live link (read-only)</button>
        <button type="button" class="primary" onclick={() => persistent(true)}>Live link (editable)</button>
      {/if}
    </div>
    {#if link}
      <input readonly value={link} onclick={(e) => (e.currentTarget as HTMLInputElement).select()} />
    {/if}
  </div>
</div>

<style>
  h2 { margin: 0 0 0.35rem; font-family: Outfit, sans-serif; }
  .hint { color: var(--muted); font-size: 0.9rem; margin: 0 0 0.75rem; }
  .stack { display: flex; flex-direction: column; gap: 0.4rem; }
  input { width: 100%; margin-top: 0.75rem; }
</style>
