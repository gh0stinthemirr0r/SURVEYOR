<script lang="ts">
  import {
    Radar,
    Play,
    Square,
    Sparkles,
    Download,
    SlidersHorizontal,
    Eye,
    EyeOff,
    Crosshair,
  } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onStartScan,
    onCancelScan,
    onLoadDemo,
    onOpenModal,
  }: {
    onStartScan: () => void;
    onCancelScan: () => void;
    onLoadDemo: () => void;
    onOpenModal: (tab: 'scan' | 'export') => void;
  } = $props();

  function setTarget(val: string) {
    store.targetInput = val;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !store.scanning) {
      onStartScan();
    }
  }
</script>

<header class="topbar glass-accent">
  <div class="brand">
    <div class="logo-orb">
      <Radar size={18} strokeWidth={2.2} />
    </div>
    <div class="brand-text">
      <div class="brand-title">SURVEYOR</div>
      <div class="brand-sub">ORBITAL INTEL v2.0</div>
    </div>
  </div>

  <div class="command-cluster">
    <div class="target-wrap">
      <Crosshair size={14} class="target-icon" />
      <input
        type="text"
        class="field target-input mono"
        bind:value={store.targetInput}
        onkeydown={handleKeydown}
        placeholder="IP, hostname, range (10.0.0.1-20), or CIDR (192.168.1.0/24)"
        disabled={store.scanning}
      />
      <div class="chips">
        <button class="chip" onclick={() => setTarget('127.0.0.1')}>Local</button>
        {#if store.netContext}
          <button class="chip" onclick={() => setTarget(store.netContext!.localCidr)}>
            {store.netContext.localCidr}
          </button>
        {/if}
        <button class="chip" onclick={() => setTarget('1.1.1.1')}>1.1.1.1</button>
      </div>
    </div>

    <select class="field preset-select" bind:value={store.presetKind} disabled={store.scanning}>
      <option value="quick">Quick · 27 Ports</option>
      <option value="top100">Top 100 Ports</option>
      <option value="top1000">Full 1–1024</option>
      <option value="custom">Custom Range</option>
    </select>

    {#if store.scanning}
      <button class="btn btn-danger action-btn" onclick={onCancelScan}>
        <Square size={13} fill="currentColor" />
        Abort
      </button>
    {:else}
      <button class="btn btn-primary action-btn" onclick={onStartScan}>
        <Play size={13} fill="currentColor" />
        Survey
      </button>
    {/if}
  </div>

  <div class="utilities">
    <button
      class="btn demo-btn"
      onclick={onLoadDemo}
      disabled={store.scanning}
      title="Load a rich 14-node enterprise infrastructure fleet across all 4 3D modes"
    >
      <Sparkles size={13} />
      Showcase
    </button>
    <button class="btn" onclick={() => onOpenModal('export')} title="Export Report">
      <Download size={13} />
      Export
    </button>
    <button class="btn btn-icon" onclick={() => onOpenModal('scan')} title="Settings & Prometheus">
      <SlidersHorizontal size={14} />
    </button>
    <button
      class="btn btn-icon"
      onclick={() => (store.hudVisible = !store.hudVisible)}
      title="Toggle Zen 3D View (H)"
    >
      {#if store.hudVisible}
        <EyeOff size={14} />
      {:else}
        <Eye size={14} />
      {/if}
    </button>
  </div>

  {#if store.scanning && store.scanProgress}
    <div class="scan-bar">
      <div class="scan-fill" style="width: {Math.max(4, store.scanProgress.progressPct)}%"></div>
    </div>
  {/if}
</header>

<style>
  .topbar {
    position: fixed;
    top: 14px;
    left: 14px;
    right: 14px;
    height: 58px;
    border-radius: 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 0 14px;
    z-index: 40;
    overflow: hidden;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
  }

  .logo-orb {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    color: var(--mint);
    background: linear-gradient(135deg, rgba(0, 245, 180, 0.18), rgba(0, 212, 255, 0.14));
    border: 1px solid rgba(0, 245, 180, 0.38);
    box-shadow: 0 0 16px rgba(0, 245, 180, 0.25);
  }

  .brand-title {
    font-size: 13.5px;
    font-weight: 800;
    letter-spacing: 0.2em;
    color: var(--text-primary);
    line-height: 1.1;
  }

  .brand-sub {
    font-size: 9px;
    font-family: var(--font-mono);
    letter-spacing: 0.14em;
    color: var(--mint);
    margin-top: 2px;
  }

  .command-cluster {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    max-width: 720px;
  }

  .target-wrap {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
  }

  .target-wrap :global(.target-icon) {
    position: absolute;
    left: 11px;
    color: var(--mint);
    pointer-events: none;
    opacity: 0.85;
  }

  .target-input {
    width: 100%;
    padding-left: 32px;
    padding-right: 175px;
    height: 36px;
  }

  .chips {
    position: absolute;
    right: 6px;
    display: flex;
    gap: 4px;
  }

  .chip {
    background: rgba(0, 212, 255, 0.1);
    color: #8ee7ff;
    border: 1px solid rgba(0, 212, 255, 0.22);
    border-radius: 6px;
    padding: 3px 6px;
    font-size: 9.5px;
    font-family: var(--font-mono);
    cursor: pointer;
    transition: all 140ms ease;
  }
  .chip:hover {
    background: rgba(0, 212, 255, 0.22);
    color: #fff;
  }

  .preset-select {
    height: 36px;
    min-width: 138px;
  }

  .action-btn {
    height: 36px;
    padding: 0 16px;
  }

  .utilities {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .demo-btn {
    border-color: rgba(157, 108, 255, 0.36);
    background: rgba(157, 108, 255, 0.14);
    color: #d6c3ff;
  }
  .demo-btn:hover:not(:disabled) {
    background: rgba(157, 108, 255, 0.26);
    border-color: rgba(157, 108, 255, 0.65);
  }

  .btn-icon {
    width: 34px;
    height: 34px;
    padding: 0;
  }

  .scan-bar {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    height: 2px;
    background: rgba(0, 245, 180, 0.12);
  }
  .scan-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--mint), var(--cyan));
    box-shadow: 0 0 12px var(--mint);
    transition: width 260ms ease;
  }

  @media (max-width: 1220px) {
    .chips {
      display: none;
    }
    .target-input {
      padding-right: 12px;
    }
  }
</style>
