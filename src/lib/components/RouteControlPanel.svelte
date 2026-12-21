<script lang="ts">
  import { Route, Play, Square } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onTrace,
    onCancel,
    onSelectHop,
  }: {
    onTrace: () => void;
    onCancel: () => void;
    onSelectHop: (hop: number) => void;
  } = $props();
</script>

<section class="panel glass-accent fade-in">
  <div class="ctrl-row">
    <div class="title-badge">
      <Route size={14} />
      <span>ROUTE CONSTELLATION</span>
    </div>
    <input class="field mono target-f" bind:value={store.routeTarget} placeholder="Destination IP or hostname" disabled={store.routeRunning} />
    <label class="ttl-lbl mono">
      TTL {store.routeMaxTtl}
      <input type="range" min="8" max="32" bind:value={store.routeMaxTtl} disabled={store.routeRunning} />
    </label>
    {#if store.routeRunning}
      <button class="btn btn-danger" onclick={onCancel}>
        <Square size={12} fill="currentColor" /> Cancel
      </button>
    {:else}
      <button class="btn btn-primary" onclick={onTrace}>
        <Play size={12} fill="currentColor" /> Trace
      </button>
    {/if}
  </div>

  {#if store.routeInfo}
    <div class="meta-bar">
      <span class="pill {store.routeInfo.destinationReached ? 'mint' : 'amber'}">
        {store.routeInfo.destinationReached ? 'DESTINATION REACHED' : 'INCOMPLETE'}
      </span>
      <span class="pill cyan">{store.routeInfo.totalHops} HOPS</span>
      <span class="pill">AVG {store.routeInfo.avgRttMs.toFixed(1)} ms</span>
      {#if store.routeInfo.failedHops > 0}
        <span class="pill amber">{store.routeInfo.failedHops} TIMEOUT</span>
      {/if}
    </div>

    <div class="hop-strip scroll-y">
      {#each store.routeInfo.hops as hop (hop.hopNumber)}
        <button
          class="hop-row"
          class:selected={store.selectedHop === hop.hopNumber}
          class:timeout={hop.timedOut}
          onclick={() => onSelectHop(hop.hopNumber)}
        >
          <span class="hop-num mono">#{hop.hopNumber}</span>
          <span class="hop-ip mono">{hop.ip ?? '* * * (Request Timed Out)'}</span>
          <span class="hop-asn">{hop.hostname ?? hop.asnHint ?? ''}</span>
          <span class="hop-rtt mono">{hop.avgRttMs !== null ? `${hop.avgRttMs.toFixed(1)} ms` : '—'}</span>
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .panel {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 84px;
    width: min(760px, calc(100vw - 360px));
    min-width: 540px;
    max-height: 240px;
    border-radius: 14px;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    z-index: 31;
  }

  .ctrl-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .title-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: var(--cyan);
  }

  .target-f { flex: 1; }

  .ttl-lbl {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    color: var(--text-secondary);
  }
  .ttl-lbl input[type='range'] {
    width: 72px;
    accent-color: var(--mint);
  }

  .meta-bar {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .hop-strip {
    max-height: 125px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .hop-row {
    display: grid;
    grid-template-columns: 38px 180px 1fr 78px;
    align-items: center;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 7px;
    border: 1px solid transparent;
    background: rgba(255, 255, 255, 0.025);
    color: var(--text-primary);
    font-size: 11px;
    cursor: pointer;
    text-align: left;
  }
  .hop-row:hover {
    background: rgba(0, 212, 255, 0.08);
    border-color: rgba(0, 212, 255, 0.25);
  }
  .hop-row.selected {
    background: rgba(0, 245, 180, 0.12);
    border-color: rgba(0, 245, 180, 0.4);
  }
  .hop-row.timeout .hop-ip {
    color: var(--amber);
  }
  .hop-num { color: var(--cyan); font-weight: 700; }
  .hop-asn { color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; }
  .hop-rtt { text-align: right; color: var(--mint); }
</style>
