<script lang="ts">
  import { countBySeverity, SEVERITIES, SEVERITY_LABEL, severityVar } from '../format';
  import type { VulnerabilityMatch } from '../types';

  let { list }: { list: VulnerabilityMatch[] } = $props();

  const counts = $derived(countBySeverity(list));
  const shown = $derived(SEVERITIES.filter((s) => counts[s] > 0));
  const title = $derived(shown.map((s) => `${counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}`).join(', '));
</script>

{#if shown.length === 0}
  <span class="muted">None</span>
{:else}
  <span class="counts" {title}>
    {#each shown as s (s)}
      <span aria-label="{counts[s]} {SEVERITY_LABEL[s].toLowerCase()}">
        <i style:background={severityVar(s)}></i>{counts[s]}
      </span>
    {/each}
  </span>
{/if}

<style>
  .counts {
    display: inline-flex;
    gap: 10px;
  }
  .counts span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  i {
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }
</style>
