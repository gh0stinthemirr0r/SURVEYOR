<script lang="ts">
  import { Play, Square, Activity } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onStart,
    onStop,
  }: {
    onStart: () => void;
    onStop: () => void;
  } = $props();

  const latest = $derived(store.trafficTicks[store.trafficTicks.length - 1] ?? null);
  const progress = $derived.by(() => {
    if (!store.trafficRunning || !latest || latest.durationSecs === 0) return 0;
    return Math.min(100, (latest.elapsedSecs / latest.durationSecs) * 100);
  });

  function sparkPath(key: 'latencyMs' | 'responseTimeMs' | 'throughputMbps' | 'jitterMs' | 'packetLossPct'): string {
    const pts = store.trafficTicks.slice(-36);
    if (pts.length < 2) return '';
    const vals = pts.map((p) => p[key]);
    const max = Math.max(1, ...vals);
    return vals
      .map((v, i) => {
        const x = (i / (vals.length - 1)) * 116;
        const y = 26 - (v / max) * 22;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  const cards = $derived([
    { key: 'latencyMs' as const, label: 'LATENCY', unit: 'ms', color: '#00f5b4', val: latest?.latencyMs ?? store.trafficSummary?.latency.avg ?? 0 },
    { key: 'responseTimeMs' as const, label: 'RESPONSE', unit: 'ms', color: '#00d4ff', val: latest?.responseTimeMs ?? store.trafficSummary?.responseTime.avg ?? 0 },
    { key: 'throughputMbps' as const, label: 'THROUGHPUT', unit: 'Mbps', color: '#9d6cff', val: latest?.throughputMbps ?? store.trafficSummary?.throughput.avg ?? 0 },
    { key: 'jitterMs' as const, label: 'JITTER', unit: 'ms', color: '#ffb020', val: latest?.jitterMs ?? store.trafficSummary?.jitter.avg ?? 0 },
    { key: 'packetLossPct' as const, label: 'LOSS', unit: '%', color: '#ff3b6b', val: latest?.packetLossPct ?? store.trafficSummary?.packetLoss.avg ?? 0 },
  ]);
</script>

<section class="panel glass-accent fade-in">
  <div class="ctrl-row">
    <div class="title-badge">
      <Activity size={14} />
      <span>LIVE TELEMETRY STREAM</span>
    </div>

    <input class="field mono target-f" bind:value={store.trafficTarget} placeholder="Target IP / Host" disabled={store.trafficRunning} />
    <input class="field mono port-f" bind:value={store.trafficPort} placeholder="Auto Port" disabled={store.trafficRunning} />
    <select class="field" bind:value={store.trafficDuration} disabled={store.trafficRunning}>
      <option value={15}>15s</option>
      <option value={30}>30s</option>
      <option value={60}>60s</option>
      <option value={180}>3m</option>
      <option value={300}>5m</option>
      <option value={0}>Continuous</option>
    </select>

    {#if store.trafficRunning}
      <button class="btn btn-danger" onclick={onStop}>
        <Square size={12} fill="currentColor" /> Stop
      </button>
    {:else}
      <button class="btn btn-primary" onclick={onStart}>
        <Play size={12} fill="currentColor" /> Start Test
      </button>
    {/if}
  </div>

  {#if store.trafficRunning && store.trafficDuration > 0}
    <div class="prog-bar"><div class="prog-fill" style="width:{progress}%"></div></div>
  {/if}

  <div class="cards">
    {#each cards as c (c.key)}
      <div class="m-card">
        <div class="m-top">
          <span class="m-label">{c.label}</span>
          <span class="m-val mono" style="color:{c.color}">
            {c.val.toFixed(1)}<small>{c.unit}</small>
          </span>
        </div>
        <svg viewBox="0 0 116 30" class="spark">
          <path d={sparkPath(c.key)} fill="none" stroke={c.color} stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </div>
    {/each}
  </div>

  {#if store.trafficSummary && !store.trafficRunning}
    <div class="summary mono">
      <span>TARGET {store.trafficSummary.target}:{store.trafficSummary.port}</span>
      <span>SAMPLES {store.trafficSummary.samples}</span>
      <span>OK {store.trafficSummary.succeeded}</span>
      <span>P95 RTT {store.trafficSummary.latency.p95.toFixed(1)} ms</span>
      <span>AVG THR {store.trafficSummary.throughput.avg.toFixed(1)} Mbps</span>
    </div>
  {/if}
</section>

<style>
  .panel {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 84px;
    width: min(860px, calc(100vw - 360px));
    min-width: 600px;
    border-radius: 14px;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    z-index: 31;
  }

  .ctrl-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .title-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: var(--cyan);
    margin-right: 4px;
  }

  .target-f { flex: 1; min-width: 140px; }
  .port-f { width: 88px; }

  .prog-bar {
    height: 2px;
    background: rgba(255, 255, 255, 0.08);
    border-radius: 99px;
    overflow: hidden;
  }
  .prog-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--mint), var(--cyan));
    transition: width 350ms linear;
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
  }

  .m-card {
    background: rgba(3, 8, 16, 0.56);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 10px;
    padding: 8px 9px 4px;
  }
  .m-top {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .m-label {
    font-size: 8.5px;
    font-weight: 800;
    letter-spacing: 0.12em;
    color: var(--text-muted);
  }
  .m-val {
    font-size: 16px;
    font-weight: 700;
  }
  .m-val small {
    font-size: 9px;
    opacity: 0.7;
    margin-left: 2px;
  }
  .spark {
    width: 100%;
    height: 28px;
    margin-top: 2px;
  }

  .summary {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 10px;
    color: var(--text-secondary);
    border-top: 1px solid rgba(255, 255, 255, 0.07);
    padding-top: 7px;
  }
</style>
