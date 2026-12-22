<script lang="ts">
  import { SEVERITIES, SEVERITY_LABEL } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { FindingFilter } from './findingFilter.svelte';
  import Severity from './Severity.svelte';

  let { filter }: { filter: FindingFilter } = $props();

  const present = $derived(SEVERITIES.filter((s) => store.findings.some((f) => f.finding.severity === s)));
  const count = (s: string) => store.findings.filter((f) => f.finding.severity === s).length;
</script>

<div class="toolbar">
  <input
    class="input"
    type="search"
    placeholder="Filter findings"
    aria-label="Filter findings"
    bind:value={filter.text}
  />
  {#each present as s (s)}
    <label class="check">
      <input type="checkbox" checked={!filter.hidden.includes(s)} onchange={() => filter.toggle(s)} />
      <Severity value={s} label="{SEVERITY_LABEL[s]} ({count(s)})" />
    </label>
  {/each}
  {#if present.length > 0}
    <label class="check exploit">
      <input type="checkbox" bind:checked={filter.exploitOnly} />
      Known exploit only
    </label>
  {/if}
</div>

<style>
  .input {
    width: 260px;
  }
  .toolbar {
    gap: 18px;
  }
  .exploit {
    padding-left: 18px;
    border-left: 1px solid var(--line);
  }
</style>
