<script lang="ts">
  import { onMount } from 'svelte';
  import { url, cycleTri, type FilterTri } from '../lib/api';
  import { showToast } from '../lib/stores';

  type FileRow = { filename: string; indexed: boolean; characterId: string | null };
  type CharRow = {
    id: string;
    name: string;
    class: string;
    subclass: string;
    rarity: string;
    skins: { default: string; alternates: string[] };
  };
  /** Edit payload; `filename` required when indexing an unindexed PNG */
  type EditRow = CharRow & { filename?: string };

  let files = $state<FileRow[]>([]);
  let chars = $state<CharRow[]>([]);
  let subclasses = $state<Record<string, string[]>>({});
  let token = $state('');
  let edit = $state<EditRow | null>(null);
  let indexedFilter = $state<FilterTri>('neutral');
  let rarityF = $state<Record<string, FilterTri>>({
    '2': 'neutral',
    '3': 'neutral',
    '4': 'neutral',
    '5': 'neutral',
    '6': 'neutral',
  });
  let classF = $state<Record<string, FilterTri>>({
    Caster: 'neutral',
    Defender: 'neutral',
    Guard: 'neutral',
    Medic: 'neutral',
    Sniper: 'neutral',
    Specialist: 'neutral',
    Supporter: 'neutral',
    Vanguard: 'neutral',
  });

  function adminHeaders(): HeadersInit {
    return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  }

  async function load() {
    token = new URLSearchParams(location.search).get('token') || sessionStorage.getItem('adminToken') || '';
    if (token) sessionStorage.setItem('adminToken', token);
    const res = await fetch(url('/admin/api/files'), { headers: adminHeaders() });
    if (!res.ok) {
      showToast('Admin auth failed', 'error');
      return;
    }
    const data = await res.json();
    files = data.files;
    chars = data.characters;
    const sub = await fetch(url('/admin/api/subclasses'), { headers: adminHeaders() });
    if (sub.ok) subclasses = await sub.json();
  }

  function charForFile(f: FileRow): CharRow | undefined {
    return chars.find((c) => c.id === f.characterId);
  }

  function visibleFiles() {
    return files.filter((f) => {
      if (indexedFilter === 'forced' && !f.indexed) return false;
      if (indexedFilter === 'discarded' && f.indexed) return false;
      const ch = charForFile(f);
      if (ch) {
        const forcedR = Object.entries(rarityF).filter(([, v]) => v === 'forced').map(([k]) => k);
        const discR = Object.entries(rarityF).filter(([, v]) => v === 'discarded').map(([k]) => k);
        if (discR.includes(ch.rarity)) return false;
        if (forcedR.length && !forcedR.includes(ch.rarity)) return false;
        const forcedC = Object.entries(classF).filter(([, v]) => v === 'forced').map(([k]) => k);
        const discC = Object.entries(classF).filter(([, v]) => v === 'discarded').map(([k]) => k);
        if (discC.includes(ch.class)) return false;
        if (forcedC.length && !forcedC.includes(ch.class)) return false;
      } else if (Object.values(rarityF).some((v) => v === 'forced') || Object.values(classF).some((v) => v === 'forced')) {
        return false;
      }
      return true;
    });
  }

  async function saveEdit() {
    if (!edit) return;
    const body: {
      id: string;
      name: string;
      class: string;
      subclass: string;
      rarity: string;
      filename?: string;
    } = {
      id: edit.id,
      name: edit.name,
      class: edit.class,
      subclass: edit.subclass,
      rarity: edit.rarity,
    };
    if (edit.filename) body.filename = edit.filename;
    const res = await fetch(url('/admin/api/update-file'), {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      showToast('Save failed', 'error');
      return;
    }
    showToast('Saved');
    edit = null;
    await load();
  }

  async function deleteFile(filename: string) {
    if (!confirm(`Delete ${filename}?`)) return;
    await fetch(url('/admin/api/delete-file'), {
      method: 'DELETE',
      headers: adminHeaders(),
      body: JSON.stringify({ filename }),
    });
    await load();
  }

  async function uploadSkin(characterId: string, file: File) {
    const fd = new FormData();
    fd.append('characterId', characterId);
    fd.append('file', file);
    const res = await fetch(url('/admin/api/upload-skin'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (!res.ok) showToast('Upload failed', 'error');
    else {
      showToast('Skin uploaded');
      await load();
    }
  }

  async function uploadNew(e: Event) {
    const form = e.target as HTMLFormElement;
    const fd = new FormData(form);
    const res = await fetch(url('/admin/api/upload-character'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    if (!res.ok) showToast('Upload failed', 'error');
    else {
      showToast('Character uploaded');
      form.reset();
      await load();
    }
  }

  onMount(load);
</script>

<div class="admin">
  <header>
    <div class="brand">Arktable Admin</div>
    <a href={url('/')}>Back to grid</a>
  </header>

  <section class="filters">
    <button type="button" class={indexedFilter} onclick={() => (indexedFilter = cycleTri(indexedFilter))}>
      Indexed: {indexedFilter}
    </button>
    {#each Object.keys(rarityF) as r}
      <button type="button" class={rarityF[r]} onclick={() => (rarityF[r] = cycleTri(rarityF[r]))}>{r}★</button>
    {/each}
    {#each Object.keys(classF) as c}
      <button type="button" class={classF[c]} onclick={() => (classF[c] = cycleTri(classF[c]))}>{c}</button>
    {/each}
  </section>

  <form class="upload" onsubmit={(e) => { e.preventDefault(); uploadNew(e); }}>
    <h3>Add character</h3>
    <input name="id" placeholder="id" required />
    <input name="name" placeholder="name" required />
    <input name="class" placeholder="class" required />
    <input name="subclass" placeholder="subclass" />
    <input name="rarity" placeholder="rarity" required />
    <input name="file" type="file" accept="image/png" required />
    <button type="submit" class="primary">Upload</button>
  </form>

  <div class="grid">
    {#each visibleFiles() as f}
      {@const ch = charForFile(f)}
      <div class="card">
        <img src={url(`/characters/${f.filename}`)} alt={f.filename} />
        <button type="button" class="x danger" onclick={() => deleteFile(f.filename)}>×</button>
        <button
          type="button"
          class="edit"
          onclick={() => {
            edit = ch
              ? { ...ch }
              : {
                  id: f.filename.replace(/\.png$/, '').replace(/_skin\d+$/, ''),
                  name: '',
                  class: 'Guard',
                  subclass: '',
                  rarity: '6',
                  skins: { default: f.filename, alternates: [] },
                  filename: f.filename,
                };
          }}
        >
          {f.indexed ? ch?.name || f.filename : 'Index'}
        </button>
        {#if ch}
          <label class="skin">
            +skin
            <input
              type="file"
              accept="image/png"
              hidden
              onchange={(e) => {
                const file = (e.currentTarget as HTMLInputElement).files?.[0];
                if (file) uploadSkin(ch.id, file);
              }}
            />
          </label>
        {/if}
      </div>
    {/each}
  </div>
</div>

{#if edit}
  <div class="modal-backdrop" role="presentation" onclick={() => (edit = null)}>
    <div class="modal" role="dialog" onclick={(e) => e.stopPropagation()}>
      <h2>Edit character</h2>
      <label>ID <input bind:value={edit.id} /></label>
      <label>Name <input bind:value={edit.name} /></label>
      <label>Class <input bind:value={edit.class} /></label>
      <label>Subclass
        <select bind:value={edit.subclass}>
          <option value="">—</option>
          {#each subclasses[edit.class] || [] as s}
            <option value={s}>{s}</option>
          {/each}
        </select>
      </label>
      <label>Rarity <input bind:value={edit.rarity} /></label>
      <button type="button" class="primary" onclick={saveEdit}>Save</button>
    </div>
  </div>
{/if}

<style>
  .admin { padding: 1rem 1.25rem 2rem; }
  header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; }
  .brand { font-family: Outfit, sans-serif; font-size: 1.5rem; font-weight: 700; color: var(--accent); }
  a { color: var(--muted); }
  .filters, .upload { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 1rem; align-items: center; }
  .upload { background: var(--bg1); border: 1px solid var(--line); padding: 0.75rem; border-radius: 8px; }
  .upload h3 { width: 100%; margin: 0 0 0.35rem; font-size: 0.95rem; }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 0.5rem;
  }
  .card { position: relative; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .card img { width: 100%; aspect-ratio: 1; object-fit: cover; display: block; }
  .x { position: absolute; top: 0.2rem; right: 0.2rem; padding: 0.1rem 0.35rem; }
  .edit, .skin {
    display: block;
    width: 100%;
    font-size: 0.75rem;
    border-radius: 0;
    border: none;
    border-top: 1px solid var(--line);
  }
  button.forced { background: var(--accent-dim); color: #04120f; }
  button.discarded { opacity: 0.4; text-decoration: line-through; }
  label { display: flex; flex-direction: column; gap: 0.25rem; margin-bottom: 0.5rem; color: var(--muted); font-size: 0.85rem; }
</style>
