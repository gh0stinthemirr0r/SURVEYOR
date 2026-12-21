<script lang="ts">
  import { Globe, Activity, Route, Grid3x3, RotateCcw, Orbit, Tag, Sparkles } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';
  import type { ViewMode } from '../types';

  let {
    onModeChange,
    onResetCamera,
  }: {
    onModeChange: (mode: ViewMode) => void;
    onResetCamera: () => void;
  } = $props();

  const modes: Array<{ id: ViewMode; label: string; key: string; icon: typeof Globe }> = [
    { id: 'topology', label: 'Topology', key: '1', icon: Globe },
    { id: 'telemetry', label: 'Telemetry', key: '2', icon: Activity },
    { id: 'route', label: 'Route', key: '3', icon: Route },
    { id: 'matrix', label: 'Matrix', key: '4', icon: Grid3x3 },
  ];
</script>

<nav class="dock glass-accent">
  <div class="mode-group">
    {#each modes as m (m.id)}
      {@const Icon = m.icon}
      <button
        class="mode-btn"
        class:active={store.mode === m.id}
        onclick={() => onModeChange(m.id)}
        title="{m.label} ({m.key})"
      >
        <Icon size={14} />
        <span>{m.label}</span>
        <kbd>{m.key}</kbd>
      </button>
    {/each}
  </div>

  <div class="divider"></div>

  <div class="cam-group">
    <button class="tool-btn" onclick={onResetCamera} title="Reset Camera (R)">
      <RotateCcw size={14} />
    </button>
    <button
      class="tool-btn"
      class:on={store.autoOrbit}
      onclick={() => (store.autoOrbit = !store.autoOrbit)}
      title="Toggle Auto-Orbit"
    >
      <Orbit size={14} />
    </button>
    <button
      class="tool-btn"
      class:on={store.showLabels}
      onclick={() => (store.showLabels = !store.showLabels)}
      title="Toggle 3D Labels"
    >
      <Tag size={14} />
    </button>
    <button
      class="tool-btn"
      class:on={store.bloomEnabled}
      onclick={() => (store.bloomEnabled = !store.bloomEnabled)}
      title="Toggle Bloom Glow"
    >
      <Sparkles size={14} />
    </button>
  </div>
</nav>

<style>
  .dock {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 16px;
    height: 52px;
    border-radius: 999px;
    padding: 6px 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    z-index: 40;
  }

  .mode-group {
    display: flex;
    gap: 4px;
  }

  .mode-btn {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 170ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .mode-btn:hover {
    color: var(--text-primary);
    background: rgba(255, 255, 255, 0.06);
  }
  .mode-btn.active {
    background: linear-gradient(135deg, rgba(0, 245, 180, 0.22), rgba(0, 212, 255, 0.18));
    border-color: rgba(0, 245, 180, 0.48);
    color: #ffffff;
    box-shadow: 0 0 18px rgba(0, 245, 180, 0.22);
  }

  kbd {
    font-family: var(--font-mono);
    font-size: 9px;
    padding: 1px 4px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.08);
    color: var(--text-muted);
  }
  .mode-btn.active kbd {
    color: var(--mint);
    background: rgba(0, 245, 180, 0.14);
  }

  .divider {
    width: 1px;
    height: 22px;
    background: rgba(255, 255, 255, 0.1);
  }

  .cam-group {
    display: flex;
    gap: 4px;
  }

  .tool-btn {
    width: 34px;
    height: 34px;
    border-radius: 999px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition: all 150ms ease;
  }
  .tool-btn:hover {
    background: rgba(255, 255, 255, 0.07);
    color: var(--text-primary);
  }
  .tool-btn.on {
    color: var(--mint);
    background: rgba(0, 245, 180, 0.12);
    border-color: rgba(0, 245, 180, 0.28);
  }
</style>
