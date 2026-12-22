<script lang="ts">
  import { ChevronUp } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';
  import Popover from './Popover.svelte';

  const latest = $derived(store.logs[0]);
</script>

<footer>
  <Popover side="above" width={560}>
    {#snippet trigger({ open, toggle })}
      <button class="activity" aria-expanded={open} title="Show activity" onclick={toggle}>
        <ChevronUp size={13} />
        <span class={latest?.level}>
          {store.scanning && store.scanProgress ? store.scanProgress.message : (latest?.text ?? 'Ready')}
        </span>
      </button>
    {/snippet}
    {#snippet children()}
      <div class="log">
        <h2>Activity</h2>
        <ol class="selectable">
          {#each store.logs as l (l.id)}
            <li class={l.level}><time>{l.time}</time><span>{l.text}</span></li>
          {:else}
            <li><span>Nothing has happened yet.</span></li>
          {/each}
        </ol>
      </div>
    {/snippet}
  </Popover>

  <div class="env">
    {#if store.promStatus.running}
      <span>Metrics exporter on port {store.promStatus.port}</span>
    {/if}
    {#if store.netContext}
      <span>{store.netContext.hostname}, {store.netContext.localIp}</span>
    {/if}
  </div>
</footer>

<style>
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 26px;
    padding: 0 14px 0 6px;
    border-top: 1px solid var(--line);
    background: var(--bg);
    color: var(--text-2);
    font-size: 12px;
  }
  .activity {
    display: flex;
    align-items: center;
    gap: 5px;
    max-width: 60vw;
    height: 24px;
    padding: 0 8px;
    border: 0;
    background: none;
    color: var(--text-2);
  }
  .activity:hover {
    background: var(--hover);
  }
  .activity span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .error {
    color: var(--danger-text);
  }
  .env {
    display: flex;
    gap: 20px;
  }
  .log {
    padding: 12px 14px;
  }
  h2 {
    margin-bottom: 8px;
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
  }
  ol {
    display: grid;
    gap: 5px;
    max-height: 300px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 64px 1fr;
    overflow-wrap: anywhere;
  }
  time {
    color: var(--text-3);
  }
</style>
