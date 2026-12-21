<script lang="ts">
  import {
    Search,
    ChevronLeft,
    ChevronRight,
    Server,
    Router,
    Database,
    Monitor,
    Terminal,
  } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let { onSelectHost }: { onSelectHost: (ip: string) => void } = $props();

  function riskColor(score: number): string {
    if (score >= 65) return '#ff3b6b';
    if (score >= 30) return '#ffb020';
    return '#00f5b4';
  }

  function iconFor(deviceType: string) {
    if (deviceType === 'router') return Router;
    if (deviceType === 'database') return Database;
    if (deviceType === 'server') return Server;
    return Monitor;
  }
</script>

{#if !store.leftRailOpen}
  <button
    class="rail-toggle glass"
    onclick={() => (store.leftRailOpen = true)}
    title="Open Telemetry Rail"
  >
    <ChevronRight size={15} />
  </button>
{:else}
  <aside class="rail glass fade-in">
    <div class="rail-head">
      <span class="section-label">FLEET TELEMETRY</span>
      <button
        class="btn btn-ghost collapse-btn"
        onclick={() => (store.leftRailOpen = false)}
        title="Collapse Rail"
      >
        <ChevronLeft size={14} />
      </button>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">ONLINE</div>
        <div class="kpi-val mono mint">{store.stats.online}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">PORTS</div>
        <div class="kpi-val mono cyan">{store.stats.ports}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">AVG RTT</div>
        <div class="kpi-val mono">
          {store.stats.avgLatency > 0 ? store.stats.avgLatency.toFixed(1) : '—'}<span class="unit">ms</span>
        </div>
      </div>
      <div class="kpi">
        <div class="kpi-label">FINDINGS</div>
        <div class="kpi-val mono" class:crimson={store.stats.vulns > 0} class:mint={store.stats.vulns === 0}>
          {store.stats.vulns}
        </div>
      </div>
    </div>

    <div class="roster-search">
      <Search size={12} class="search-ico" />
      <input
        type="text"
        class="field search-input"
        bind:value={store.hostFilter}
        placeholder="Filter hosts, OS, role…"
      />
    </div>

    <div class="roster scroll-y">
      {#if store.filteredHosts.length === 0}
        <div class="empty-state">
          <div class="empty-title">No Nodes Surveyed</div>
          <div class="empty-sub">Run a live Survey or click Showcase to illuminate the 3D constellation.</div>
        </div>
      {:else}
        {#each store.filteredHosts as host (host.ip)}
          {@const Icon = iconFor(host.deviceType)}
          <button
            class="host-row"
            class:selected={host.ip === store.selectedHostIp}
            onclick={() => onSelectHost(host.ip)}
          >
            <span class="risk-dot" style="background: {riskColor(host.riskScore)}; box-shadow: 0 0 8px {riskColor(host.riskScore)}"></span>
            <div class="host-icon">
              <Icon size={13} />
            </div>
            <div class="host-meta">
              <div class="host-ip mono">{host.ip}</div>
              <div class="host-sub">
                {host.hostname ? host.hostname.split('.')[0] : host.osGuess}
              </div>
            </div>
            <div class="host-badges">
              <span class="port-chip mono">{host.ports.length}p</span>
              <span class="rtt mono">{host.latencyMs.toFixed(0)}ms</span>
            </div>
          </button>
        {/each}
      {/if}
    </div>

    <div class="console">
      <div class="console-head">
        <Terminal size={11} />
        <span>EVENT STREAM</span>
        {#if store.scanning}
          <span class="pulse-dot" style="background: var(--mint); margin-left: auto"></span>
        {/if}
      </div>
      <div class="console-body scroll-y mono">
        {#each store.logs.slice(0, 12) as log (log.id)}
          <div class="log-line {log.level}">
            <span class="log-time">{log.time}</span>
            <span class="log-txt">{log.text}</span>
          </div>
        {/each}
      </div>
    </div>
  </aside>
{/if}

<style>
  .rail-toggle {
    position: fixed;
    left: 14px;
    top: 86px;
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    color: var(--mint);
    cursor: pointer;
    z-index: 30;
  }

  .rail {
    position: fixed;
    left: 14px;
    top: 86px;
    bottom: 86px;
    width: 288px;
    border-radius: 14px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    z-index: 30;
  }

  .rail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .section-label {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.16em;
    color: var(--text-secondary);
  }

  .collapse-btn {
    padding: 4px;
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }

  .kpi {
    background: rgba(3, 8, 16, 0.55);
    border: 1px solid rgba(255, 255, 255, 0.06);
    border-radius: 10px;
    padding: 8px 10px;
  }

  .kpi-label {
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.12em;
    color: var(--text-muted);
  }

  .kpi-val {
    font-size: 20px;
    font-weight: 700;
    margin-top: 2px;
    color: var(--text-primary);
  }
  .kpi-val .unit {
    font-size: 10px;
    color: var(--text-muted);
    margin-left: 2px;
  }
  .mint { color: var(--mint); }
  .cyan { color: var(--cyan); }
  .crimson { color: var(--crimson); }

  .roster-search {
    position: relative;
    display: flex;
    align-items: center;
  }
  .roster-search :global(.search-ico) {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }
  .search-input {
    width: 100%;
    padding: 6px 10px 6px 28px;
    font-size: 11.5px;
  }

  .roster {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-right: 2px;
  }

  .empty-state {
    padding: 26px 12px;
    text-align: center;
  }
  .empty-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-secondary);
  }
  .empty-sub {
    font-size: 11px;
    color: var(--text-muted);
    margin-top: 5px;
    line-height: 1.45;
  }

  .host-row {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: 9px;
    background: rgba(255, 255, 255, 0.02);
    border: 1px solid transparent;
    color: var(--text-primary);
    cursor: pointer;
    text-align: left;
    transition: all 140ms ease;
  }
  .host-row:hover {
    background: rgba(0, 245, 180, 0.06);
    border-color: rgba(0, 245, 180, 0.22);
  }
  .host-row.selected {
    background: rgba(0, 245, 180, 0.12);
    border-color: rgba(0, 245, 180, 0.45);
  }

  .risk-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .host-icon {
    color: var(--text-secondary);
    display: grid;
    place-items: center;
  }

  .host-meta {
    flex: 1;
    min-width: 0;
  }
  .host-ip {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-primary);
  }
  .host-sub {
    font-size: 10px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .host-badges {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 1px;
    flex-shrink: 0;
  }
  .port-chip {
    font-size: 9.5px;
    color: var(--cyan);
  }
  .rtt {
    font-size: 9px;
    color: var(--text-muted);
  }

  .console {
    height: 122px;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
    padding-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .console-head {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.12em;
    color: var(--text-muted);
  }
  .console-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 9.5px;
    line-height: 1.35;
  }
  .log-line {
    display: flex;
    gap: 6px;
    color: var(--text-secondary);
  }
  .log-time {
    color: var(--text-muted);
    flex-shrink: 0;
  }
  .log-line.mint .log-txt { color: var(--mint); }
  .log-line.cyan .log-txt { color: var(--cyan); }
  .log-line.amber .log-txt { color: var(--amber); }
  .log-line.crimson .log-txt { color: #ff7c9d; }
</style>
