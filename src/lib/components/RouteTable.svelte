<script lang="ts">
  import { plural, ms } from '../format';
  import { niceTicks } from '../scene/RouteModel';
  import { store } from '../stores/surveyor.svelte';
  import { moveRow } from './rows';

  const info = $derived(store.routeInfo);
  const top = $derived.by(() => {
    const all = info?.hops.flatMap((h) => h.rttsMs.filter((v) => v !== null)) ?? [];
    return niceTicks(Math.max(1, ...all), 3).at(-1)!;
  });
  const range = (vals: (number | null)[]) => {
    const v = vals.filter((x) => x !== null);
    return v.length ? { lo: (Math.min(...v) / top) * 100, hi: (Math.max(...v) / top) * 100 } : null;
  };
</script>

<div class="pane-head">
  <div class="grow">
    {#if info && info.hops.length > 0}
      <strong>
        {#if store.routeRunning}
          {plural(info.totalHops, 'hop')} so far
        {:else if info.destinationReached}
          Reached {info.destination} in {plural(info.totalHops, 'hop')}
        {:else}
          Did not reach {info.destination} within {plural(info.totalHops, 'hop')}
        {/if}
      </strong>{#if info.failedHops > 0}, {info.failedHops} did not reply{/if}{#if info.resolvedIp && info.resolvedIp !== info.destination}, resolved to {info.resolvedIp}{/if}
    {:else}
      <strong>Hops</strong>
    {/if}
  </div>
</div>

<div class="table-wrap">
  <table class="data">
    <colgroup>
      <col style:width="6%" />
      <col style:width="13%" />
      <col style:width="20%" />
      <col style:width="11%" />
      <col style:width="10%" />
      <col style:width="8%" />
      <col />
    </colgroup>
    <thead>
      <tr>
        <th class="num">Hop</th>
        <th>Address</th>
        <th>Name</th>
        <th>Network</th>
        <th class="num">Average</th>
        <th class="num">Lost</th>
        <th>
          {#if info?.hops.length}
            <span class="scale"><span>Round trip, 0 ms</span><span>{top} ms</span></span>
          {:else}
            Round trip
          {/if}
        </th>
      </tr>
    </thead>
    <tbody>
      {#each info?.hops ?? [] as h (h.hopNumber)}
        <tr
          tabindex="0"
          aria-selected={h.hopNumber === store.selectedHop}
          onclick={() => (store.selectedHop = h.hopNumber)}
          onkeydown={(e) => moveRow(e, () => (store.selectedHop = h.hopNumber))}
        >
          <td class="num">{h.hopNumber}</td>
          {#if h.timedOut}
            <td class="muted" colspan="3">No reply</td>
          {:else}
            <td>{h.ip ?? ''}</td>
            <td class="clip" title={h.hostname}>{h.hostname ?? ''}</td>
            <td>{h.asnHint ?? ''}</td>
          {/if}
          <td class="num">{h.avgRttMs === null ? '' : ms(h.avgRttMs)}</td>
          <td class="num">{Math.round(h.packetLossPct)}%</td>
          <td title={h.rttsMs.map((v) => (v === null ? 'no reply' : ms(v))).join(', ')}>
            {@render probes(h.rttsMs, h.avgRttMs)}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if !info || info.hops.length === 0}
    <div class="blank">{store.routeRunning ? 'Waiting for the first hop to answer.' : 'Each hop on the way is listed here.'}</div>
  {/if}
</div>

{#snippet probes(rtts: (number | null)[], avg: number | null)}
  <div class="track">
    {#if avg !== null}
      <span class="span" style:left="{range(rtts)?.lo}%" style:right="{100 - (range(rtts)?.hi ?? 0)}%"></span>
      {#each rtts as v, i (i)}
        {#if v !== null}<i style:left="{(v / top) * 100}%"></i>{/if}
      {/each}
    {/if}
  </div>
{/snippet}

<style>
  table {
    min-width: 860px;
  }
  .scale {
    display: flex;
    justify-content: space-between;
  }
  .track {
    position: relative;
    height: 9px;
    margin: 0 5px;
    background: linear-gradient(var(--line), var(--line)) center / 100% 1px no-repeat;
  }
  .span {
    position: absolute;
    top: 3px;
    height: 3px;
    background: var(--accent);
    opacity: 0.45;
  }
  .track i {
    position: absolute;
    top: 0;
    width: 9px;
    height: 9px;
    margin-left: -4.5px;
    border: 1px solid var(--surface);
    border-radius: 50%;
    background: var(--accent);
  }
</style>
