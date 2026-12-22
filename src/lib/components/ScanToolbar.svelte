<script lang="ts">
  import { SlidersHorizontal } from 'lucide-svelte';
  import { cancelScan, startScan } from '../actions';
  import { store } from '../stores/surveyor.svelte';
  import Popover from './Popover.svelte';

  const suggestions = $derived(
    [
      store.netContext && { value: store.netContext.localCidr, label: 'Your network' },
      { value: '127.0.0.1', label: 'This computer' },
    ].filter((s) => s !== null),
  );
</script>

<form
  class="toolbar"
  onsubmit={(e) => {
    e.preventDefault();
    void startScan();
  }}
>
  <label class="field target">
    Target
    <input
      class="input"
      list="scan-targets"
      spellcheck="false"
      autocomplete="off"
      placeholder="Address, hostname, range or CIDR"
      title="For example 192.168.1.10, 192.168.1.1-50 or 192.168.1.0/24"
      bind:value={store.targetInput}
      disabled={store.scanning}
    />
    <datalist id="scan-targets">
      {#each suggestions as s (s.value)}
        <option value={s.value}>{s.label}</option>
      {/each}
    </datalist>
  </label>

  <label class="field">
    Ports
    <select class="input" bind:value={store.presetKind} disabled={store.scanning}>
      <option value="quick">Common services (27)</option>
      <option value="top100">Top 100</option>
      <option value="top1000">1 to 1024</option>
      <option value="custom">Custom range</option>
    </select>
  </label>

  {#if store.presetKind === 'custom'}
    <span class="field range">
      <input
        class="input"
        type="number"
        min="1"
        max="65535"
        aria-label="First port"
        bind:value={store.customStart}
        disabled={store.scanning}
      />
      to
      <input
        class="input"
        type="number"
        min={store.customStart}
        max="65535"
        aria-label="Last port"
        bind:value={store.customEnd}
        disabled={store.scanning}
      />
    </span>
  {/if}

  <Popover width={330}>
    {#snippet trigger({ open, toggle })}
      <button type="button" class="btn" aria-expanded={open} disabled={store.scanning} onclick={toggle}>
        <SlidersHorizontal size={14} /> Options
      </button>
    {/snippet}
    {#snippet children()}
      <div class="options">
        <label class="check"><input type="checkbox" bind:checked={store.serviceDetection} />Identify services from their responses</label>
        <label class="check"><input type="checkbox" bind:checked={store.tlsInspection} />Inspect TLS certificates</label>
        <label class="check"><input type="checkbox" bind:checked={store.vulnScan} />Match known vulnerabilities</label>
        <label class="check"><input type="checkbox" bind:checked={store.osDetection} />Estimate operating system</label>
        <label class="check"><input type="checkbox" bind:checked={store.scanUdp} />Probe UDP ports 53, 123 and 161</label>
        <label class="check"><input type="checkbox" bind:checked={store.scanNonResponsive} />List addresses that do not respond</label>
        <hr />
        <label class="pair">
          Timeout per port, ms
          <input class="input" type="number" min="200" max="3000" bind:value={store.timeoutMs} />
        </label>
        <label class="pair">
          Connections open at once
          <input class="input" type="number" min="8" max="1024" bind:value={store.concurrency} />
        </label>
      </div>
    {/snippet}
  </Popover>

  {#if store.scanning}
    <button type="button" class="btn" disabled={store.scanCancelling} onclick={cancelScan}>
      {store.scanCancelling ? 'Cancelling…' : 'Cancel scan'}
    </button>
  {:else}
    <button type="submit" class="btn primary" disabled={!store.targetInput.trim()}>Scan</button>
  {/if}

  {#if store.scanning}
    <div class="progress" role="status">
      {#if store.scanProgress}
        {store.scanProgress.completedHosts} of {store.scanProgress.totalHosts} addresses checked
        <progress max="100" value={store.scanProgress.progressPct}></progress>
      {:else}
        Resolving targets…
      {/if}
    </div>
  {/if}
</form>

<style>
  .target {
    flex: 0 1 340px;
  }
  .target .input {
    flex: 1;
    min-width: 0;
  }
  .target .input::-webkit-calendar-picker-indicator {
    opacity: 0.55;
  }
  .range .input {
    width: 68px;
  }
  .options {
    display: grid;
    gap: 9px;
    padding: 14px;
  }
  hr {
    width: 100%;
    margin: 3px 0;
    border: 0;
    border-top: 1px solid var(--line);
  }
  .pair {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .pair .input {
    width: 82px;
    text-align: right;
  }
  .progress {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-left: auto;
    color: var(--text-2);
    white-space: nowrap;
  }
  progress {
    appearance: none;
    width: 150px;
    height: 4px;
    border: 0;
  }
  progress::-webkit-progress-bar {
    border-radius: 2px;
    background: var(--line);
  }
  progress::-webkit-progress-value {
    border-radius: 2px;
    background: var(--accent);
    transition: width 200ms var(--ease);
  }
</style>
