<script lang="ts">
  import { ArrowDown, ArrowUp } from 'lucide-svelte';
  import { selectHost } from '../actions';
  import { compareIp, deviceLabel, hostName, ms, plural, RISK_LABEL, RISK_VAR, riskBand } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { HostScanResult } from '../types';
  import { moveRow } from './rows';
  import SeverityCounts from './SeverityCounts.svelte';

  type Column = { id: string; label: string; num?: boolean; desc?: boolean; compare: (a: HostScanResult, b: HostScanResult) => number };

  const columns: Column[] = [
    { id: 'name', label: 'Host', compare: (a, b) => hostName(a).localeCompare(hostName(b), 'en', { numeric: true }) },
    { id: 'ip', label: 'Address', compare: (a, b) => compareIp(a.ip, b.ip) },
    { id: 'type', label: 'Type', compare: (a, b) => a.deviceType.localeCompare(b.deviceType) },
    { id: 'os', label: 'Operating system', compare: (a, b) => a.osGuess.localeCompare(b.osGuess) },
    { id: 'ports', label: 'Open ports', desc: true, compare: (a, b) => a.ports.length - b.ports.length },
    { id: 'latency', label: 'Latency', num: true, desc: true, compare: (a, b) => a.latencyMs - b.latencyMs },
    { id: 'findings', label: 'Findings', desc: true, compare: (a, b) => a.vulnerabilities.length - b.vulnerabilities.length },
    { id: 'risk', label: 'Risk', desc: true, compare: (a, b) => a.riskScore - b.riskScore },
  ];

  let sort = $state({ id: 'risk', dir: -1 });
  let filter = $state('');

  const shown = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const col = columns.find((c) => c.id === sort.id)!;
    return store.hosts
      .filter(
        (h) =>
          !q ||
          [h.ip, h.hostname, h.osGuess, deviceLabel(h.deviceType), h.vendor, ...h.ports.map((p) => `${p.port} ${p.service}`)]
            .join(' ')
            .toLowerCase()
            .includes(q),
      )
      .sort((a, b) => col.compare(a, b) * sort.dir || compareIp(a.ip, b.ip));
  });

  function sortBy(c: Column) {
    if (sort.id === c.id) sort.dir = -sort.dir;
    else sort = { id: c.id, dir: c.desc ? -1 : 1 };
  }
</script>

<div class="pane-head">
  <div class="grow">
    {#if store.hosts.length > 0}
      <strong>{plural(store.stats.total, 'host')}</strong>,
      {#if store.stats.online < store.stats.total}{store.stats.online} online,{/if}
      {plural(store.stats.ports, 'open port')}, {plural(store.stats.findings, 'finding')}, {ms(store.stats.avgLatency)} average latency
    {:else}
      <strong>Hosts</strong>
    {/if}
  </div>
  <input class="input" type="search" placeholder="Filter hosts" aria-label="Filter hosts" bind:value={filter} />
</div>

<div class="table-wrap">
  <table class="data">
    <colgroup>
      <col style:width="15%" />
      <col style:width="10%" />
      <col style:width="9%" />
      <col style:width="19%" />
      <col />
      <col style:width="8%" />
      <col style:width="11%" />
      <col style:width="11%" />
    </colgroup>
    <thead>
      <tr>
        {#each columns as c (c.id)}
          <th
            class={[c.num && 'num']}
            aria-sort={sort.id === c.id ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}
          >
            <button onclick={() => sortBy(c)}>
              {c.label}
              {#if sort.id === c.id}
                {#if sort.dir > 0}<ArrowUp size={12} />{:else}<ArrowDown size={12} />{/if}
              {/if}
            </button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each shown as h (h.ip)}
        <tr
          tabindex="0"
          aria-selected={h.ip === store.selectedHostIp}
          onclick={() => selectHost(h.ip)}
          onkeydown={(e) => moveRow(e, () => selectHost(h.ip))}
        >
          <td class="name">{hostName(h)}</td>
          <td>{h.ip}</td>
          <td>{deviceLabel(h.deviceType)}</td>
          <td class="clip" title={h.osGuess}>{h.osGuess}</td>
          <td class="clip" title={h.ports.map((p) => `${p.port} ${p.service}`).join(', ')}>
            {#if h.ports.length > 0}
              {h.ports.map((p) => p.port).join(', ')}
            {:else}
              <span class="muted">None</span>
            {/if}
          </td>
          <td class="num">{h.online ? ms(h.latencyMs) : 'Offline'}</td>
          <td><SeverityCounts list={h.vulnerabilities} /></td>
          <td>
            <span class="risk" title={RISK_LABEL[riskBand(h.riskScore)]}>
              <span class="bar"><i style:width="{h.riskScore}%" style:background={RISK_VAR[riskBand(h.riskScore)]}></i></span>
              {Math.round(h.riskScore)}
            </span>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if store.hosts.length > 0 && shown.length === 0}
    <div class="blank">No host matches “{filter}”. <button class="link" onclick={() => (filter = '')}>Clear the filter</button></div>
  {:else if store.hosts.length === 0}
    <div class="blank">{store.scanning ? 'Waiting for the first host to answer.' : 'Scanned hosts are listed here.'}</div>
  {/if}
</div>

<style>
  .pane-head .input {
    width: 210px;
    height: 28px;
  }
  table {
    min-width: 860px;
  }
  th button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: none;
    font-weight: 500;
  }
  th button:hover,
  th[aria-sort] button {
    color: var(--text);
  }
  .name {
    font-weight: 600;
  }
  .risk {
    display: inline-flex;
    align-items: center;
    gap: 9px;
  }
  .bar {
    width: 56px;
    height: 5px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 3px;
  }
</style>
