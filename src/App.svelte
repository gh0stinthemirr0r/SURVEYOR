<script lang="ts">
  import { X } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import { init, selectHost, setView } from './lib/actions';
  import ChangesTable from './lib/components/ChangesTable.svelte';
  import ChangesToolbar from './lib/components/ChangesToolbar.svelte';
  import { FindingFilter } from './lib/components/findingFilter.svelte';
  import FindingsTable from './lib/components/FindingsTable.svelte';
  import FindingsToolbar from './lib/components/FindingsToolbar.svelte';
  import Header from './lib/components/Header.svelte';
  import HostTable from './lib/components/HostTable.svelte';
  import Inspector from './lib/components/Inspector.svelte';
  import PerformanceToolbar from './lib/components/PerformanceToolbar.svelte';
  import PerformanceView from './lib/components/PerformanceView.svelte';
  import RouteTable from './lib/components/RouteTable.svelte';
  import RouteToolbar from './lib/components/RouteToolbar.svelte';
  import ScanToolbar from './lib/components/ScanToolbar.svelte';
  import SettingsDialog from './lib/components/SettingsDialog.svelte';
  import SnapshotsDialog from './lib/components/SnapshotsDialog.svelte';
  import Splitter from './lib/components/Splitter.svelte';
  import Stage from './lib/components/Stage.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import { store } from './lib/stores/surveyor.svelte';
  import { applyTheme, loadThemePreference, onSystemThemeChange } from './lib/theme';
  import type { View } from './lib/types';

  const VIEWS: View[] = ['network', 'findings', 'changes', 'performance', 'route'];
  const SPLIT_KEY = 'surveyor.split';

  const filter = new FindingFilter();
  let split = $state(Number(localStorage.getItem(SPLIT_KEY)) || 0.56);

  const withMap = $derived(store.view !== 'performance');

  /** In Changes the details come from the snapshots being compared, so a removed host can still be read. */
  const inspected = $derived.by(() => {
    if (store.view === 'route' || store.view === 'performance') return null;
    const diff = store.view === 'changes' ? store.activeDiff : null;
    if (!diff) return { host: store.selectedHost, note: '' };
    const inSnapshot = (id: string) => {
      const snapshot = store.snapshots.find((s) => s.id === id);
      return { snapshot, host: snapshot?.hosts.find((h) => h.ip === store.selectedHostIp) ?? null };
    };
    const current = inSnapshot(diff.targetId);
    if (current.host) return { host: current.host, note: '' };
    const before = inSnapshot(diff.baselineId);
    return { host: before.host, note: `No longer on the network. Details are from ${before.snapshot?.label}.` };
  });

  $effect(() => localStorage.setItem(SPLIT_KEY, String(split)));

  store.theme = loadThemePreference();
  store.resolvedTheme = applyTheme(store.theme);

  onMount(() => {
    const offTheme = onSystemThemeChange(() => (store.resolvedTheme = applyTheme(store.theme)));
    const ready = init();
    return () => {
      offTheme();
      void ready.then((off) => off());
    };
  });

  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || store.dialog) return;
    const typing = (e.target as HTMLElement).closest?.('input, select, textarea');
    if (e.key === 'Escape' && !typing) selectHost(null);
    if (typing) return;
    const view = VIEWS[Number(e.key) - 1];
    if (view) setView(view);
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="app">
  <Header />

  {#if store.view === 'network'}
    <ScanToolbar />
  {:else if store.view === 'findings'}
    <FindingsToolbar {filter} />
  {:else if store.view === 'changes'}
    <ChangesToolbar />
  {:else if store.view === 'performance'}
    <PerformanceToolbar />
  {:else}
    <RouteToolbar />
  {/if}

  {#if store.notice}
    <div class="notice" role="alert">
      <span class="selectable">{store.notice}</span>
      <button class="btn quiet icon small" aria-label="Dismiss" onclick={() => (store.notice = null)}><X size={14} /></button>
    </div>
  {:else if store.scanNote && store.view === 'network'}
    <div class="notice note" role="status">
      <span class="selectable">{store.scanNote}</span>
      <button class="btn quiet icon small" aria-label="Dismiss" onclick={() => (store.scanNote = null)}><X size={14} /></button>
    </div>
  {/if}

  <main>
    <div class="center">
      <!-- The map stays mounted so its camera and WebGL context survive a view change. -->
      <div class="map" hidden={!withMap} style:flex={store.mapExpanded ? '1' : `0 0 ${split * 100}%`}>
        <Stage />
      </div>
      {#if withMap && !store.mapExpanded}
        <Splitter bind:value={split} />
        <div class="table">
          {#if store.view === 'network'}
            <HostTable />
          {:else if store.view === 'findings'}
            <FindingsTable {filter} />
          {:else if store.view === 'changes'}
            <ChangesTable />
          {:else}
            <RouteTable />
          {/if}
        </div>
      {/if}
      {#if store.view === 'performance'}
        <PerformanceView />
      {/if}
    </div>
    {#if inspected?.host}
      <Inspector host={inspected.host} note={inspected.note} />
    {/if}
  </main>

  <StatusBar />
</div>

{#if store.dialog === 'settings'}
  <SettingsDialog />
{:else if store.dialog === 'snapshots'}
  <SnapshotsDialog />
{/if}

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 8px 5px 14px;
    border-bottom: 1px solid var(--line);
    background: var(--danger-soft);
    color: var(--danger-text);
  }
  .notice.note {
    background: var(--warning-soft);
    color: var(--text);
  }
  main {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .center {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .map {
    min-height: 0;
  }
  .map[hidden] {
    display: none;
  }
  .table {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--surface);
  }
</style>
