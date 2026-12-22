<script lang="ts">
  import { ArrowRight } from 'lucide-svelte';
  import { compareSnapshots, saveSnapshot } from '../actions';
  import { dateTime } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { ScanSnapshot } from '../types';

  const label = (s: ScanSnapshot) => `${s.label} (${dateTime(s.createdAt)})`;
</script>

<div class="toolbar">
  <label class="field">
    Compare
    <select class="input" bind:value={store.baselineId} onchange={compareSnapshots} disabled={store.snapshots.length === 0}>
      <option value="">Choose the older snapshot</option>
      {#each store.snapshots as s (s.id)}
        <option value={s.id} disabled={s.id === store.targetSnapId}>{label(s)}</option>
      {/each}
    </select>
  </label>
  <ArrowRight size={15} class="muted" aria-hidden="true" />
  <select
    class="input"
    aria-label="Newer snapshot"
    bind:value={store.targetSnapId}
    onchange={compareSnapshots}
    disabled={store.snapshots.length === 0}
  >
    <option value="">Choose the newer snapshot</option>
    {#each store.snapshots as s (s.id)}
      <option value={s.id} disabled={s.id === store.baselineId}>{label(s)}</option>
    {/each}
  </select>
  <span class="spacer"></span>
  <button class="btn" disabled={store.snapshots.length === 0} onclick={() => (store.dialog = 'snapshots')}>
    Manage snapshots
  </button>
  <button class="btn" disabled={store.hosts.length === 0 || store.scanning} onclick={saveSnapshot}>Save snapshot</button>
</div>

<style>
  select {
    width: 290px;
    min-width: 0;
  }
  .field {
    min-width: 0;
  }
</style>
