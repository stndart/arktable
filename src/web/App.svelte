<script lang="ts">
  import { onMount } from 'svelte';
  import { api, url, type Character, type ProfileState, masteryOf } from './lib/api';
  import {
    characters,
    profile,
    user,
    oidcEnabled,
    toast,
    readOnly,
    shareMode,
    shareId,
    shareUserId,
    isAdmin,
    filters,
    showToast,
    guessMode,
    clearGuesses,
  } from './lib/stores';
  import Grid from './components/Grid.svelte';
  import FilterBar from './components/FilterBar.svelte';
  import AuthModal from './components/AuthModal.svelte';
  import ShareModal from './components/ShareModal.svelte';
  import AddPanel from './components/AddPanel.svelte';
  import AdminPanel from './components/AdminPanel.svelte';
  import LuckyPopup from './components/LuckyPopup.svelte';

  let showAuth = $state(false);
  let showShare = $state(false);
  let showAdd = $state(false);
  let deleteMode = $state(false);
  let luckyId = $state<string | null>(null);
  let loading = $state(true);
  let banner = $state('');
  let chromeHidden = $state(false);
  let lastScrollPos = 0;

  function parseRoute() {
    const path = location.pathname;
    const base = (window as unknown as { __ARK_BASE__?: string }).__ARK_BASE__ || '';
    const rel = base && path.startsWith(base) ? path.slice(base.length) : path;
    const sharedUser = rel.match(/^\/shared\/user\/([^/?]+)/);
    const sharedSnap = rel.match(/^\/shared\/([^/?]+)/);
    const edit = new URLSearchParams(location.search).get('edit') === 'true';

    if (document.body.dataset.admin === '1') {
      isAdmin.set(true);
      return;
    }
    if (sharedUser) {
      shareMode.set('user');
      shareUserId.set(decodeURIComponent(sharedUser[1]));
      readOnly.set(!edit);
      banner = edit ? 'Editing shared grid' : 'Viewing shared grid';
    } else if (sharedSnap && sharedSnap[1] !== 'user') {
      shareMode.set('snapshot');
      shareId.set(decodeURIComponent(sharedSnap[1]));
      readOnly.set(!edit);
      banner = edit ? 'Editing shared snapshot' : 'Viewing shared snapshot';
    }
  }

  async function load() {
    parseRoute();
    try {
      const cfg = await api<{ oidcEnabled: boolean; adminPath: string }>('/api/config');
      oidcEnabled.set(cfg.oidcEnabled);
      const path = location.pathname;
      const base = (window as unknown as { __ARK_BASE__?: string }).__ARK_BASE__ || '';
      const rel = base && path.startsWith(base) ? path.slice(base.length) : path;
      if (rel.includes(`/${cfg.adminPath}`) || document.body.dataset.admin === '1') {
        isAdmin.set(true);
      }

      const chars = await api<{ characters: Character[] }>('/api/characters');
      characters.set(chars.characters);

      const me = await api<{ user: { id: string; email: string } | null }>('/api/me');
      user.set(me.user);

      let state: ProfileState | null = null;
      let mode: 'none' | 'snapshot' | 'user' = 'none';
      let sid: string | null = null;
      let uid: string | null = null;
      shareMode.subscribe((v) => (mode = v))();
      shareId.subscribe((v) => (sid = v))();
      shareUserId.subscribe((v) => (uid = v))();

      if (mode === 'snapshot' && sid) {
        state = await api<ProfileState>(`/api/shared/${sid}`);
      } else if (mode === 'user' && uid) {
        state = await api<ProfileState>(`/api/shared/user/${uid}`);
      } else if (me.user) {
        state = await api<ProfileState>('/api/profile');
      } else {
        try {
          const raw = localStorage.getItem('gridState');
          if (raw) state = JSON.parse(raw);
        } catch {
          /* ignore */
        }
      }
      if (state) profile.set(state);

      if (new URLSearchParams(location.search).get('auth_error')) {
        showToast('Authelia login failed — try again', 'error');
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Load failed', 'error');
      if (getShareMode() !== 'none') {
        setTimeout(() => location.assign(url('/')), 3000);
      }
    } finally {
      loading = false;
    }
  }

  function getShareMode() {
    let m: 'none' | 'snapshot' | 'user' = 'none';
    shareMode.subscribe((v) => (m = v))();
    return m;
  }

  async function persist(state: ProfileState) {
    profile.set(state);
    localStorage.setItem('gridState', JSON.stringify(state));
    let ro = false;
    readOnly.subscribe((v) => (ro = v))();
    if (ro) return;

    let mode: 'none' | 'snapshot' | 'user' = 'none';
    let sid: string | null = null;
    let uid: string | null = null;
    let u: { id: string; email: string } | null = null;
    shareMode.subscribe((v) => (mode = v))();
    shareId.subscribe((v) => (sid = v))();
    shareUserId.subscribe((v) => (uid = v))();
    user.subscribe((v) => (u = v))();

    try {
      if (mode === 'snapshot' && sid) {
        await api('/api/save-shared', {
          method: 'POST',
          body: JSON.stringify({ ...state, snapshotId: sid }),
        });
      } else if (mode === 'user' && uid) {
        await api('/api/save', {
          method: 'POST',
          body: JSON.stringify({ ...state, userId: uid }),
        });
      } else if (u) {
        await api('/api/save', {
          method: 'POST',
          body: JSON.stringify({ ...state, userId: u.id }),
        });
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Save failed', 'error');
    }
  }

  function visibleIds(chars: Character[], state: ProfileState, f: typeof $filters): string[] {
    const forcedM = Object.entries(f.mastery).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discM = Object.entries(f.mastery).filter(([, v]) => v === 'discarded').map(([k]) => k);
    const forcedR = Object.entries(f.rarity).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discR = Object.entries(f.rarity).filter(([, v]) => v === 'discarded').map(([k]) => k);
    const forcedC = Object.entries(f.class).filter(([, v]) => v === 'forced').map(([k]) => k);
    const discC = Object.entries(f.class).filter(([, v]) => v === 'discarded').map(([k]) => k);

    const map = new Map(chars.map((c) => [c.id, c]));
    return state.layout.filter((id) => {
      const ch = map.get(id);
      if (!ch) return false;
      const m = masteryOf(state.marks[id]);
      if (discM.includes(m)) return false;
      if (forcedM.length && !forcedM.includes(m)) return false;
      if (discR.includes(ch.rarity)) return false;
      if (forcedR.length && !forcedR.includes(ch.rarity)) return false;
      if (discC.includes(ch.class)) return false;
      if (forcedC.length && !forcedC.includes(ch.class)) return false;
      return true;
    });
  }

  function lucky(chars: Character[], state: ProfileState, f: typeof $filters) {
    const ids = visibleIds(chars, state, f);
    if (!ids.length) {
      showToast('Nothing visible', 'error');
      return;
    }
    luckyId = ids[Math.floor(Math.random() * ids.length)];
  }

  function exportProfile(state: ProfileState) {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'arktable-profile.json';
    a.click();
  }

  async function importProfile(file: File) {
    const text = await file.text();
    const data = JSON.parse(text) as ProfileState;
    await api('/api/import', { method: 'POST', body: JSON.stringify(data) });
    await persist(data);
    showToast('Imported');
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST', body: '{}' });
    user.set(null);
    location.reload();
  }

  function onScroll() {
    if (window.innerWidth > 768) {
      chromeHidden = false;
      return;
    }
    const y = window.pageYOffset || document.documentElement.scrollTop;
    if (y > lastScrollPos && y > 80) chromeHidden = true;
    else chromeHidden = false;
    lastScrollPos = y;
  }

  onMount(() => {
    load();
    lastScrollPos = window.pageYOffset;
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  });
</script>

{#if $isAdmin}
  <AdminPanel />
{:else}
  <div class="shell">
    <div class="chrome" class:hidden={chromeHidden}>
      <header class="top">
        <div class="brand-block">
          <div class="brand">Arktable</div>
          {#if banner}<div class="banner">{banner}</div>{/if}
        </div>
        <div class="actions">
          {#if !$readOnly}
            <button type="button" onclick={() => (showAdd = true)}>Add</button>
            <button type="button" class:danger={deleteMode} onclick={() => (deleteMode = !deleteMode)}>
              {deleteMode ? 'Done' : 'Delete'}
            </button>
          {/if}
          <button
            type="button"
            class:active={$guessMode}
            onclick={() => {
              guessMode.update((on) => {
                if (on) clearGuesses();
                return !on;
              });
            }}
          >
            {$guessMode ? 'Guessing…' : 'Guess mode'}
          </button>
          {#if $guessMode}
            <button type="button" class="ghost" onclick={() => clearGuesses()}>Clear guesses</button>
          {/if}
          <button type="button" onclick={() => lucky($characters, $profile, $filters)}>I'm lucky!</button>
          <button type="button" onclick={() => (showShare = true)}>Share</button>
          <button type="button" onclick={() => exportProfile($profile)}>Export</button>
          <label class="btn">
            Import
            <input
              type="file"
              accept="application/json"
              hidden
              onchange={(e) => {
                const f = (e.currentTarget as HTMLInputElement).files?.[0];
                if (f) importProfile(f);
              }}
            />
          </label>
          {#if $user}
            <span class="email">{$user.email}</span>
            <button type="button" class="ghost" onclick={logout}>Logout</button>
          {:else if getShareMode() === 'none'}
            <button type="button" class="primary" onclick={() => (showAuth = true)}>Login</button>
          {/if}
        </div>
      </header>
      <FilterBar />
    </div>

    {#if loading}
      <div class="loading">Loading grid…</div>
    {:else}
      <Grid {deleteMode} onPersist={persist} />
    {/if}
  </div>
{/if}

{#if showAuth}
  <AuthModal onClose={() => (showAuth = false)} />
{/if}
{#if showShare}
  <ShareModal onClose={() => (showShare = false)} />
{/if}
{#if showAdd}
  <AddPanel onClose={() => (showAdd = false)} onPersist={persist} />
{/if}
{#if luckyId}
  <LuckyPopup id={luckyId} onClose={() => (luckyId = null)} />
{/if}
{#if $toast}
  <div class="toast {$toast.kind}">{$toast.text}</div>
{/if}

<style>
  .shell {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .chrome {
    position: sticky;
    top: 0;
    z-index: 10;
    transition: transform 0.22s ease;
    will-change: transform;
  }
  .chrome.hidden {
    transform: translateY(-100%);
  }
  @media (min-width: 769px) {
    .chrome.hidden {
      transform: none;
    }
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: center;
    justify-content: space-between;
    padding: 1rem 1.25rem 0.5rem;
    border-bottom: 1px solid var(--line);
    background: color-mix(in srgb, var(--bg1) 92%, transparent);
    backdrop-filter: blur(8px);
  }
  .brand {
    font-size: 1.65rem;
    font-weight: 700;
    color: var(--accent);
  }
  .banner {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .email {
    color: var(--muted);
    font-size: 0.85rem;
    margin-left: 0.35rem;
  }
  .loading {
    padding: 3rem;
    text-align: center;
    color: var(--muted);
  }
</style>
