<script lang="ts">
  import { store } from '../stores/surveyor.svelte';

  let { onSelectHost }: { onSelectHost: (ip: string) => void } = $props();
</script>

<div class="labels-layer">
  {#if store.showLabels}
    {#each store.labels as lbl (lbl.id)}
      {#if lbl.kind === 'core'}
        <div
          class="core-tag mono"
          style="transform: translate({lbl.x}px, {lbl.y}px) translate(-50%, -100%)"
        >
          {lbl.text}
        </div>
      {:else if lbl.kind === 'host'}
        <button
          class="host-tag mono"
          class:selected={lbl.selected}
          style="transform: translate({lbl.x}px, {lbl.y}px) translate(-50%, -100%); --c: {lbl.color}"
          onclick={() => onSelectHost(lbl.id)}
        >
          <span class="dot"></span>
          <span>{lbl.text}</span>
          {#if lbl.portsCount !== undefined}
            <span class="cnt">{lbl.portsCount}p</span>
          {/if}
        </button>
      {:else}
        <div
          class="mini-tag mono"
          style="transform: translate({lbl.x}px, {lbl.y}px) translate(-50%, -100%); color: {lbl.color}"
        >
          <span>{lbl.text}</span>
          {#if lbl.subtext}
            <small>{lbl.subtext}</small>
          {/if}
        </div>
      {/if}
    {/each}
  {/if}

  {#if store.hover}
    <div
      class="tooltip glass-accent"
      style="left: {Math.min(window.innerWidth - 260, store.hover.x + 16)}px; top: {Math.max(82, store.hover.y - 12)}px; border-color: {store.hover.color}55"
    >
      <div class="tt-title mono" style="color: {store.hover.color}">{store.hover.title}</div>
      <div class="tt-sub">{store.hover.subtitle}</div>
      <div class="tt-meta mono">{store.hover.meta}</div>
    </div>
  {/if}
</div>

<style>
  .labels-layer {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 12;
    overflow: hidden;
  }

  .core-tag {
    position: absolute;
    left: 0;
    top: 0;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.18em;
    color: var(--mint);
    text-shadow: 0 0 10px rgba(0, 245, 180, 0.7);
    opacity: 0.85;
  }

  .host-tag {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--c) 40%, transparent);
    background: rgba(5, 9, 17, 0.76);
    color: #eaf8f5;
    font-size: 9.5px;
    font-weight: 600;
    cursor: pointer;
    backdrop-filter: blur(8px);
    transition: border-color 120ms ease, background 120ms ease;
    white-space: nowrap;
  }
  .host-tag:hover,
  .host-tag.selected {
    border-color: var(--c);
    background: rgba(7, 15, 26, 0.94);
    box-shadow: 0 0 14px color-mix(in srgb, var(--c) 35%, transparent);
  }
  .host-tag .dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--c);
  }
  .host-tag .cnt {
    color: var(--text-muted);
    font-size: 8.5px;
  }

  .mini-tag {
    position: absolute;
    left: 0;
    top: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.9);
    white-space: nowrap;
  }
  .mini-tag small {
    font-size: 8px;
    color: var(--text-secondary);
    font-weight: 500;
  }

  .tooltip {
    position: fixed;
    padding: 8px 11px;
    border-radius: 10px;
    max-width: 240px;
    z-index: 50;
  }
  .tt-title {
    font-size: 11px;
    font-weight: 700;
  }
  .tt-sub {
    font-size: 10px;
    color: var(--text-secondary);
    margin-top: 2px;
  }
  .tt-meta {
    font-size: 9.5px;
    color: var(--text-muted);
    margin-top: 3px;
  }
</style>
