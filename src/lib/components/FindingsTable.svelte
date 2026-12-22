<script lang="ts">
  import { selectFinding } from '../actions';
  import { hostName, plural } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { FindingFilter } from './findingFilter.svelte';
  import { moveRow } from './rows';
  import Severity from './Severity.svelte';

  let { filter }: { filter: FindingFilter } = $props();

  const shown = $derived(filter.apply(store.findings));
  const affected = $derived(new Set(shown.map((r) => r.host.ip)).size);
</script>

<div class="pane-head">
  <div class="grow">
    {#if store.findings.length > 0}
      <strong>
        {shown.length === store.findings.length
          ? plural(shown.length, 'finding')
          : `${shown.length} of ${plural(store.findings.length, 'finding')}`}
      </strong>
      on {plural(affected, 'host')}
    {:else}
      <strong>Findings</strong>
    {/if}
  </div>
</div>

<div class="table-wrap">
  <table class="data">
    <colgroup>
      <col style:width="10%" />
      <col style:width="7%" />
      <col />
      <col style:width="17%" />
      <col style:width="16%" />
      <col style:width="14%" />
      <col style:width="11%" />
    </colgroup>
    <thead>
      <tr>
        <th>Severity</th>
        <th class="num">CVSS</th>
        <th>Finding</th>
        <th>Identifier</th>
        <th>Host</th>
        <th>Service</th>
        <th>Known exploit</th>
      </tr>
    </thead>
    <tbody>
      {#each shown as r (r.key)}
        <tr
          tabindex="0"
          aria-selected={r.key === store.selectedFinding}
          onclick={() => selectFinding(r.host.ip, r.key)}
          onkeydown={(e) => moveRow(e, () => selectFinding(r.host.ip, r.key))}
        >
          <td><Severity value={r.finding.severity} /></td>
          <td class="num">{r.finding.cvss.toFixed(1)}</td>
          <td class="clip title" title={r.finding.title}>{r.finding.title}</td>
          <td>{r.finding.id}</td>
          <td>{hostName(r.host)}</td>
          <td class="clip" title={r.finding.service}>{r.finding.port ? `${r.finding.port}, ` : ''}{r.finding.service}</td>
          <td>{r.finding.exploitAvailable ? 'Yes' : 'No'}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if shown.length === 0}
    <div class="blank">
      {#if store.findings.length > 0}
        No finding matches these filters. <button class="link" onclick={() => filter.clear()}>Clear the filters</button>
      {:else if store.hosts.length > 0}
        No known vulnerabilities or risky exposures were found on {plural(store.hosts.length, 'host')}.
      {:else}
        Findings are listed here after a scan.
      {/if}
    </div>
  {/if}
</div>

<style>
  table {
    min-width: 860px;
  }
  .title {
    font-weight: 600;
  }
</style>
