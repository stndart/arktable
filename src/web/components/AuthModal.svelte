<script lang="ts">
  import { api, url } from '../lib/api';
  import { user, oidcEnabled, showToast } from '../lib/stores';

  let { onClose }: { onClose: () => void } = $props();
  let tab = $state<'login' | 'register'>('login');
  let email = $state('');
  let password = $state('');
  let busy = $state(false);

  async function submit() {
    busy = true;
    try {
      const path = tab === 'login' ? '/auth/login' : '/auth/register';
      const res = await api<{ user: { id: string; email: string } }>(path, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      user.set(res.user);
      showToast(tab === 'login' ? 'Logged in' : 'Registered');
      onClose();
      location.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Auth failed', 'error');
    } finally {
      busy = false;
    }
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div class="modal" role="dialog" onclick={(e) => e.stopPropagation()}>
    <h2>{tab === 'login' ? 'Login' : 'Register'}</h2>
    <div class="tabs">
      <button type="button" class:primary={tab === 'login'} onclick={() => (tab = 'login')}>Login</button>
      <button type="button" class:primary={tab === 'register'} onclick={() => (tab = 'register')}>Register</button>
    </div>
    <label>Email <input bind:value={email} type="email" autocomplete="username" /></label>
    <label>Password <input bind:value={password} type="password" autocomplete="current-password" /></label>
    <button type="button" class="primary" disabled={busy} onclick={submit}>
      {busy ? '…' : tab === 'login' ? 'Login' : 'Create account'}
    </button>
    {#if $oidcEnabled}
      <a class="btn primary oidc" href={url('/auth/oidc/start')}>Login with Authelia</a>
    {/if}
  </div>
</div>

<style>
  h2 { margin: 0 0 0.75rem; font-family: Outfit, sans-serif; }
  .tabs { display: flex; gap: 0.35rem; margin-bottom: 0.75rem; }
  label { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 0.65rem; font-size: 0.9rem; color: var(--muted); }
  .oidc { display: block; text-align: center; text-decoration: none; margin-top: 0.75rem; }
</style>
