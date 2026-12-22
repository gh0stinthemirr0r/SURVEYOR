<script lang="ts">
  import { plural, seconds } from '../format';
  import { niceTicks } from '../scene/RouteModel';
  import { store } from '../stores/surveyor.svelte';
  import type { MetricStats, TrafficMetricTick, TrafficSummary } from '../types';

  type Key = 'latencyMs' | 'responseTimeMs' | 'jitterMs' | 'packetLossPct' | 'throughputMbps';
  type SummaryKey = 'latency' | 'responseTime' | 'jitter' | 'packetLoss' | 'throughput';

  const METRICS: Array<{ key: Key; summary: SummaryKey; label: string; hint: string; unit: string; floor: number }> = [
    { key: 'latencyMs', summary: 'latency', label: 'Latency', hint: 'Time to open a connection', unit: 'ms', floor: 5 },
    { key: 'responseTimeMs', summary: 'responseTime', label: 'Response time', hint: 'Time to the first reply', unit: 'ms', floor: 5 },
    { key: 'jitterMs', summary: 'jitter', label: 'Jitter', hint: 'Smoothed change in latency', unit: 'ms', floor: 2 },
    { key: 'packetLossPct', summary: 'packetLoss', label: 'Loss', hint: 'Failed probes in the last 20', unit: '%', floor: 10 },
    { key: 'throughputMbps', summary: 'throughput', label: 'Throughput', hint: 'Estimated, not a speed test', unit: 'Mbps', floor: 10 },
  ];
  const WINDOW = 300;
  const PAD = { top: 16, bottom: 14 };

  let plotW = $state(0);
  let plotH = $state(0);
  let cursor = $state<number | null>(null);

  const ticks = $derived(store.trafficTicks);
  const last = $derived(ticks.at(-1));
  const elapsed = $derived(last?.elapsedSecs ?? 0);
  const domain = $derived.by<[number, number]>(() => {
    const total = last?.durationSecs ?? 0;
    if (total > 0) return [0, Math.max(total, elapsed)];
    const end = Math.max(60, elapsed);
    return [Math.max(0, end - WINDOW), end];
  });
  const visible = $derived(ticks.filter((t) => t.elapsedSecs >= domain[0]));
  const timeTicks = $derived(niceTicks(domain[1] - domain[0], 6).map((t) => t + domain[0]).filter((t) => t <= domain[1]));
  const focused = $derived(cursor === null ? undefined : visible[Math.min(cursor, visible.length - 1)]);
  const shown = $derived(focused ?? last);

  const x = (t: number) => ((t - domain[0]) / (domain[1] - domain[0])) * plotW;

  /** Loss and jitter are running figures; the rest are unknown when a probe gets no answer. */
  const answered = $derived(ticks.some((t) => t.success));
  const known = (t: TrafficMetricTick, key: Key) => t.success || key === 'packetLossPct' || (key === 'jitterMs' && answered);

  function liveStats(key: Key): MetricStats | null {
    const v = ticks.filter((t) => known(t, key)).map((t) => t[key]).sort((a, b) => a - b);
    if (!v.length) return null;
    return {
      min: v[0],
      avg: v.reduce((a, b) => a + b, 0) / v.length,
      p95: v[Math.ceil(v.length * 0.95) - 1],
      max: v[v.length - 1],
    };
  }

  const rows = $derived(
    METRICS.map((m) => {
      const values = visible.filter((t) => known(t, m.key)).map((t) => t[m.key]);
      const scale = niceTicks(Math.max(m.floor, ...values), 2);
      const top = scale[scale.length - 1];
      const y = (v: number) => plotH - PAD.bottom - (v / top) * (plotH - PAD.top - PAD.bottom);
      let d = '';
      let pen = false;
      for (const t of visible) {
        if (!known(t, m.key)) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${x(t.elapsedSecs).toFixed(1)},${y(t[m.key]).toFixed(1)}`;
        pen = true;
      }
      const s: TrafficSummary | null = store.trafficRunning ? null : store.trafficSummary;
      return { ...m, d, y, scale, stats: s && s.succeeded > 0 ? s[m.summary] : liveStats(m.key) };
    }),
  );

  const failures = $derived(visible.filter((t) => !t.success));
  const digits = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));
  const read = (t: TrafficMetricTick | undefined, key: Key) => (!t ? '' : known(t, key) ? digits(t[key]) : 'No reply');

  function onMove(e: PointerEvent) {
    if (!visible.length) return;
    const t = domain[0] + (e.offsetX / plotW) * (domain[1] - domain[0]);
    let best = 0;
    visible.forEach((v, i) => {
      if (Math.abs(v.elapsedSecs - t) < Math.abs(visible[best].elapsedSecs - t)) best = i;
    });
    cursor = best;
  }

  function onKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step || !visible.length) return;
    e.preventDefault();
    cursor = Math.max(0, Math.min(visible.length - 1, (cursor ?? visible.length - 1) + step));
  }
</script>

{#if ticks.length === 0}
  <div class="empty">
    {#if store.trafficRunning}
      <h2>Connecting to {store.trafficTarget}</h2>
      <p>The first measurements arrive in a moment.</p>
    {:else}
      <h2>No test run yet</h2>
      <p>Enter a target above to measure its latency, jitter, loss and throughput twice a second.</p>
    {/if}
  </div>
{:else}
  <div class="view">
    <div class="pane-head">
      <div class="grow">
        <strong>{last?.target}, port {last?.port}</strong>:
        {plural(ticks.length, 'probe')}, {ticks.filter((t) => !t.success).length} failed,
        {seconds(elapsed)}{last?.durationSecs ? ` of ${seconds(last.durationSecs)}` : ''}
      </div>
      {#if failures.length > 0}<div class="key"><i></i>Failed probe</div>{/if}
    </div>

    <div class="grid">
      <div class="heads">
        <span></span>
        <span></span>
        <span></span>
        {#each ['Min', 'Average', '95th pct', 'Max'] as h (h)}<span class="num">{h}</span>{/each}
      </div>

      {#each rows as r, i (r.key)}
        <div class="row">
          <div class="name">
            <h3>{r.label}</h3>
            <div class="value">
              {read(shown, r.key)}{#if shown && known(shown, r.key)}<small>{r.unit}</small>{/if}
            </div>
            <p>{r.hint}</p>
          </div>
          <div class="axis" style:height="{plotH}px">
            {#each r.scale as v (v)}<span style:top="{r.y(v)}px">{v}</span>{/each}
          </div>
          {#if i === 0}
            <div class="plot" bind:clientWidth={plotW} bind:clientHeight={plotH}>{@render chart(r, true)}</div>
          {:else}
            <div class="plot">{@render chart(r, false)}</div>
          {/if}
          {#each [r.stats?.min, r.stats?.avg, r.stats?.p95, r.stats?.max] as v, j (j)}
            <span class="num">{v === undefined ? '' : digits(v)}</span>
          {/each}
        </div>
      {/each}

      <div class="times">
        {#each timeTicks as t (t)}<span style:left="{x(t)}px">{seconds(t)}</span>{/each}
      </div>

      <div
        class="overlay"
        style:width="{plotW}px"
        role="slider"
        tabindex="0"
        aria-label="Moment in the test"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, visible.length - 1)}
        aria-valuenow={cursor ?? Math.max(0, visible.length - 1)}
        aria-valuetext={shown
          ? `${seconds(shown.elapsedSecs)}: ${METRICS.map((m) => `${m.label} ${read(shown, m.key)} ${m.unit}`).join(', ')}`
          : undefined}
        onpointermove={onMove}
        onpointerleave={() => (cursor = null)}
        onblur={() => (cursor = null)}
        onkeydown={onKey}
      >
        {#if focused}
          <div class="cursor" style:left="{x(focused.elapsedSecs)}px">
            <span>{focused.elapsedSecs.toFixed(1)} s</span>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

{#snippet chart(r: (typeof rows)[number], marks: boolean)}
  <svg width={plotW} height={plotH} aria-hidden="true">
    {#each r.scale as v (v)}
      <line class="rule" x1="0" x2={plotW} y1={Math.round(r.y(v)) + 0.5} y2={Math.round(r.y(v)) + 0.5} />
    {/each}
    {#if marks}
      {#each failures as f (f.sequence)}
        <rect class="fail" x={x(f.elapsedSecs) - 1.5} y={r.y(0) - 9} width="3" height="9" />
      {/each}
    {/if}
    <path d={r.d} />
    {#if focused && known(focused, r.key)}
      <circle cx={x(focused.elapsedSecs)} cy={r.y(focused[r.key])} r="4" />
    {/if}
  </svg>
{/snippet}

<style>
  .view {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: var(--surface);
  }
  .key {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--text-2);
    font-size: 12px;
  }
  .key i {
    width: 3px;
    height: 9px;
    background: var(--critical);
  }
  .grid {
    --name: 190px;
    --axis: 46px;
    --stats: 72px;
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 6px 14px 30px;
    overflow: hidden;
  }
  .heads,
  .row {
    display: grid;
    grid-template-columns: var(--name) var(--axis) minmax(0, 1fr) repeat(4, var(--stats));
  }
  .heads {
    color: var(--text-2);
    font-size: 12px;
  }
  .num {
    text-align: right;
  }
  .row {
    flex: 1;
    align-items: center;
    min-height: 0;
    border-top: 1px solid var(--line);
  }
  .heads + .row {
    border-top: 0;
  }
  h3 {
    font-size: 13px;
    font-weight: 600;
  }
  .name p {
    color: var(--text-3);
    font-size: 12px;
    line-height: 1.3;
  }
  .value {
    font: 600 22px/1.25 var(--font-display);
  }
  .value small {
    margin-left: 4px;
    color: var(--text-2);
    font: 400 12px var(--font);
  }
  .axis {
    position: relative;
  }
  .axis span {
    position: absolute;
    right: 8px;
    color: var(--text-3);
    font-size: 11px;
    line-height: 0;
  }
  .plot {
    align-self: stretch;
    min-width: 0;
    overflow: hidden;
  }
  svg {
    display: block;
  }
  path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  circle {
    fill: var(--accent);
    stroke: var(--surface);
    stroke-width: 2;
  }
  .rule {
    stroke: var(--line);
  }
  .fail {
    fill: var(--critical);
  }
  .times {
    position: absolute;
    bottom: 8px;
    left: calc(14px + var(--name) + var(--axis));
    height: 16px;
  }
  .times span {
    position: absolute;
    transform: translateX(-50%);
    color: var(--text-3);
    font-size: 11px;
    white-space: nowrap;
  }
  .times span:first-child {
    transform: none;
  }
  .overlay {
    position: absolute;
    top: 24px;
    bottom: 30px;
    left: calc(14px + var(--name) + var(--axis));
    cursor: crosshair;
  }
  .cursor {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--text-3);
    pointer-events: none;
  }
  .cursor span {
    position: absolute;
    bottom: -22px;
    padding: 1px 6px;
    border-radius: 3px;
    background: var(--text);
    color: var(--surface);
    font-size: 11px;
    white-space: nowrap;
    transform: translateX(-50%);
  }

  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: var(--surface);
  }
  .empty h2 {
    font: 600 20px/1.3 var(--font-display);
  }
  .empty p {
    margin-top: 6px;
    color: var(--text-2);
  }
</style>
