<script lang="ts">
  import { loadSample, openSnapshot, setView, startScan } from '../actions';
  import { dateTime, plural } from '../format';
  import { store } from '../stores/surveyor.svelte';

  const recent = $derived(store.snapshots.slice(0, 3));
</script>

<div class="empty">
  {#if store.view === 'route'}
    <h2>No route traced yet</h2>
    <p>Enter a destination above to see each hop and how long it takes to answer.</p>
  {:else if store.view === 'changes'}
    <h2>Nothing to compare yet</h2>
    <p>
      {#if store.snapshots.length < 2}
        Each finished scan is saved as a snapshot. Scan the same network twice to see what changed between them.
      {:else}
        Choose an older and a newer snapshot above.
      {/if}
    </p>
  {:else if store.scanning}
    <h2>Looking for hosts</h2>
    <p>Each one appears here as soon as it answers.</p>
  {:else if store.view === 'findings'}
    <h2>No findings to show</h2>
    <p>Findings come from scan results.</p>
    <div class="actions">
      <button class="btn" onclick={() => setView('network')}>Go to Network</button>
    </div>
  {:else}
    <h2>No hosts yet</h2>
    <p>Scan your network to map every device, its open ports and known vulnerabilities.</p>
    <div class="actions">
      <button class="btn primary" disabled={!store.targetInput.trim()} onclick={startScan}>
        Scan {store.targetInput.trim() || 'your network'}
      </button>
      <button class="btn" onclick={loadSample}>Open sample network</button>
    </div>
    {#if recent.length > 0}
      <div class="recent">
        <h3>Recent scans</h3>
        {#each recent as s (s.id)}
          <button class="link" onclick={() => openSnapshot(s)}>
            {s.label}
            <span>{dateTime(s.createdAt)}, {plural(s.hostCount, 'host')}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--map-ground);
    text-align: center;
  }
  h2 {
    font: 600 20px/1.3 var(--font-display);
  }
  p {
    max-width: 46ch;
    text-wrap: balance;
    margin-top: 6px;
    color: var(--text-2);
  }
  .actions {
    display: flex;
    gap: 8px;
    margin-top: 18px;
  }
  .recent {
    display: grid;
    gap: 6px;
    margin-top: 30px;
    text-align: left;
  }
  h3 {
    color: var(--text-2);
    font-size: 12px;
    font-weight: 500;
  }
  .recent span {
    margin-left: 8px;
    color: var(--text-3);
  }
</style>
