<script lang="ts">
  import { Grid3x3, Save, GitCompare } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onSaveSnapshot,
    onCompare,
    onSelectHost,
  }: {
    onSaveSnapshot: () => void;
    onCompare: () => void;
    onSelectHost: (ip: string) => void;
  } = $props();
</script>

<section class="panel glass-accent fade-in">
  <div class="ctrl-row">
    <div class="title-badge">
      <Grid3x3 size={14} />
      <span>THREAT & DIFF MATRIX</span>
    </div>

    <div class="seg">
      <button class:active={store.matrixView === 'threat'} onclick={() => (store.matrixView = 'threat')}>
        Threat City
      </button>
      <button class:active={store.matrixView === 'diff'} onclick={() => (store.matrixView = 'diff')}>
        Scan Diff
      </button>
    </div>

    <button class="btn" onclick={onSaveSnapshot} disabled={store.hosts.length === 0}>
      <Save size={12} /> Snapshot
    </button>
  </div>

  {#if store.matrixView === 'diff'}
    <div class="diff-controls">
      <select class="field" bind:value={store.baselineId}>
        <option value="">Baseline snapshot…</option>
        {#each store.snapshots as s (s.id)}
          <option value={s.id}>{s.label} ({s.hostCount}h / {s.portCount}p)</option>
        {/each}
      </select>
      <span class="arrow">→</span>
      <select class="field" bind:value={store.targetSnapId}>
        <option value="">Target snapshot…</option>
        {#each store.snapshots as s (s.id)}
          <option value={s.id}>{s.label} ({s.hostCount}h / {s.portCount}p)</option>
        {/each}
      </select>
      <button class="btn btn-primary" onclick={onCompare} disabled={!store.baselineId || !store.targetSnapId}>
        <GitCompare size={12} /> Compare
      </button>
    </div>

    {#if store.activeDiff}
      {@const sum = store.activeDiff.summary}
      <div class="pills">
        <span class="pill mint">+{sum.totalNewHosts} HOSTS</span>
        <span class="pill cyan">-{sum.totalMissingHosts} REMOVED</span>
        <span class="pill mint">+{sum.totalNewPorts} PORTS</span>
        <span class="pill cyan">-{sum.totalClosedPorts} CLOSED</span>
        <span class="pill crimson">+{sum.totalNewVulns} CVEs</span>
        <span class="pill {sum.riskDelta > 0 ? 'crimson' : 'mint'}">
          Δ RISK {sum.riskDelta >= 0 ? '+' : ''}{sum.riskDelta.toFixed(1)}
        </span>
      </div>

      <div class="diff-list scroll-y">
        {#each store.activeDiff.hostDiffs as hd (hd.ip)}
          <button class="diff-item" onclick={() => onSelectHost(hd.ip)}>
            <span class="pill {hd.status === 'added' ? 'mint' : hd.status === 'removed' ? 'cyan' : 'amber'}">
              {hd.status}
            </span>
            <span class="mono ip">{hd.ip}</span>
            <span class="detail">
              {#if hd.newPorts.length > 0}+{hd.newPorts.length}p{/if}
              {#if hd.closedPorts.length > 0} -{hd.closedPorts.length}p{/if}
              {#if hd.newVulns.length > 0} · +{hd.newVulns.length} CVE{/if}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}
</section>

<style>
  .panel {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 84px;
    width: min(760px, calc(100vw - 360px));
    min-width: 520px;
    max-height: 220px;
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
    justify-content: space-between;
    gap: 10px;
  }

  .title-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: var(--amber);
  }

  .seg {
    display: flex;
    background: rgba(0, 0, 0, 0.35);
    padding: 3px;
    border-radius: 8px;
    gap: 3px;
  }
  .seg button {
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 700;
    padding: 5px 10px;
    cursor: pointer;
  }
  .seg button.active {
    background: rgba(255, 176, 32, 0.2);
    color: #ffd07a;
  }

  .diff-controls {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .diff-controls select {
    flex: 1;
    min-width: 0;
  }
  .arrow {
    color: var(--text-muted);
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .diff-list {
    max-height: 92px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 5px;
  }
  .diff-item {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 5px 8px;
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.06);
    color: var(--text-primary);
    cursor: pointer;
    font-size: 10.5px;
  }
  .diff-item:hover {
    border-color: rgba(0, 245, 180, 0.32);
  }
  .ip { font-weight: 600; }
  .detail { margin-left: auto; color: var(--text-secondary); font-size: 9.5px; }
</style>
