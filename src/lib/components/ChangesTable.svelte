<script lang="ts">
  import { selectHost } from '../actions';
  import { hostName, plural, signed } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { DiffSummary } from '../types';
  import { moveRow } from './rows';

  const STATUS = { added: 'Added', removed: 'Removed', changed: 'Changed' };

  const list = (vals: Array<string | number>) => (vals.length ? vals.join(', ') : '');

  function describe(s: DiffSummary): string {
    const hosts = [
      s.totalNewHosts && `${plural(s.totalNewHosts, 'host')} added`,
      s.totalMissingHosts && `${s.totalMissingHosts} removed`,
      s.totalHostsChanged && `${s.totalHostsChanged} changed`,
    ].filter(Boolean);
    const rest = [
      s.totalNewPorts && `${plural(s.totalNewPorts, 'port')} opened`,
      s.totalClosedPorts && `${s.totalClosedPorts} closed`,
      s.totalNewVulns && plural(s.totalNewVulns, 'new finding'),
      s.totalResolvedVulns && `${s.totalResolvedVulns} resolved`,
      `average risk ${signed(s.riskDelta)}`,
    ].filter(Boolean);
    return [...hosts, ...rest].join(', ');
  }
</script>

<div class="pane-head">
  <div class="grow">
    {#if store.activeDiff}
      <strong>{describe(store.activeDiff.summary)}</strong>
    {:else}
      <strong>Changes</strong>
    {/if}
  </div>
</div>

<div class="table-wrap">
  <table class="data">
    <colgroup>
      <col style:width="10%" />
      <col style:width="16%" />
      <col style:width="11%" />
      <col style:width="13%" />
      <col style:width="13%" />
      <col />
      <col style:width="10%" />
    </colgroup>
    <thead>
      <tr>
        <th>Change</th>
        <th>Host</th>
        <th>Address</th>
        <th>Ports opened</th>
        <th>Ports closed</th>
        <th>Findings and system</th>
        <th class="num">Risk</th>
      </tr>
    </thead>
    <tbody>
      {#each store.activeDiff?.hostDiffs ?? [] as d (d.ip)}
        <tr
          tabindex="0"
          aria-selected={d.ip === store.selectedHostIp}
          onclick={() => selectHost(d.ip)}
          onkeydown={(e) => moveRow(e, () => selectHost(d.ip))}
        >
          <td><span class="status"><i style:background="var(--{d.status})"></i>{STATUS[d.status]}</span></td>
          <td class="name">{hostName(d)}</td>
          <td>{d.ip}</td>
          <td class="clip" title={list(d.newServices)}>{list(d.newPorts)}</td>
          <td class="clip" title={list(d.removedServices)}>{list(d.closedPorts)}</td>
          <td class="clip">
            {[
              d.newVulns.length && `New: ${d.newVulns.join(', ')}`,
              d.resolvedVulns.length && `Resolved: ${d.resolvedVulns.join(', ')}`,
              d.osChanged && `System: ${d.previousOs ?? 'unknown'} to ${d.currentOs ?? 'unknown'}`,
            ]
              .filter(Boolean)
              .join('. ')}
          </td>
          <td class="num">{signed(d.riskDelta)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if store.activeDiff && store.activeDiff.hostDiffs.length === 0}
    <div class="blank">Nothing changed between these two snapshots.</div>
  {:else if !store.activeDiff}
    <div class="blank">Added, removed and changed hosts are listed here.</div>
  {/if}
</div>

<style>
  table {
    min-width: 860px;
  }
  .name {
    font-weight: 600;
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .status i {
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }
</style>
