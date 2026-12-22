<script lang="ts">
  import { Maximize2, Minimize2, Scan, Tag } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import { selectHost } from '../actions';
  import { changedMapHosts, toMapHost } from '../scene/adapters';
  import { Viewport, type Hover } from '../scene/Viewport';
  import { store } from '../stores/surveyor.svelte';
  import EmptyMap from './EmptyMap.svelte';

  let canvasHost: HTMLDivElement;
  let labelHost: HTMLDivElement;
  let viewport = $state.raw<Viewport | null>(null);
  let hover = $state.raw<Hover | null>(null);
  let plan = $state(false);
  let width = $state(0);
  let failed = $state(false);

  const mapHosts = $derived(
    store.view === 'changes'
      ? store.activeDiff
        ? changedMapHosts(store.activeDiff, store.snapshots)
        : []
      : store.hosts.map((h) => toMapHost(h)),
  );

  const legend = $derived.by(() => {
    if (store.view === 'findings') {
      return {
        title: 'One block per finding',
        items: [
          ['--critical', 'Critical'],
          ['--high', 'High'],
          ['--medium', 'Medium'],
          ['--low', 'Low'],
        ],
      };
    }
    if (store.view === 'changes') {
      return {
        title: 'Since the baseline',
        items: [
          ['--added', 'Added'],
          ['--changed', 'Changed'],
          ['--removed', 'Removed'],
        ],
      };
    }
    if (store.view === 'route') return { title: 'Column height is round-trip time', items: [['--medium', 'Lost probes']] };
    return {
      title: 'Risk',
      items: [
        ['--map-plate', 'Low'],
        ['--medium', 'Elevated'],
        ['--critical', 'High'],
      ],
    };
  });

  const blank = $derived(store.view === 'route' ? !store.routeInfo : mapHosts.length === 0);

  onMount(() => {
    try {
      viewport = new Viewport(canvasHost, labelHost, {
        onSelect(model, id) {
          if (model === 'route') store.selectedHop = id ? Number(id) : null;
          else selectHost(id, false);
        },
        onHover: (h) => (hover = h),
      });
    } catch {
      failed = true;
    }
    return () => viewport?.dispose();
  });

  // Data first, then the reading, so a switch animates between two views of the same hosts.
  $effect(() => {
    if (store.view === 'performance' || store.view === 'route') return;
    viewport?.map.setHosts(mapHosts);
    viewport?.redraw();
  });
  $effect(() => {
    if (!viewport || store.view === 'performance') return;
    if (store.view === 'route') {
      viewport.show('route');
    } else {
      viewport.map.setReading(store.view);
      viewport.show('map');
    }
    viewport.redraw();
  });
  $effect(() => {
    viewport?.map.setSelected(store.selectedHostIp);
    viewport?.redraw();
  });
  $effect(() => {
    if (store.revealRequest && store.selectedHostIp) viewport?.reveal(store.selectedHostIp);
  });
  $effect(() => {
    viewport?.route.setRoute(store.routeInfo);
    viewport?.redraw();
  });
  $effect(() => {
    viewport?.route.setSelected(store.selectedHop);
    viewport?.redraw();
  });
  $effect(() => viewport?.setLabels(store.showLabels));
  $effect(() => viewport?.setPlanView(plan));
  $effect(() => {
    void store.resolvedTheme;
    viewport?.refreshTheme();
  });

  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || store.dialog || store.view === 'performance') return;
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'r') viewport?.resetView();
    else if (key === 'p') plan = !plan;
    else if (key === 'l') store.showLabels = !store.showLabels;
    else if (key === 'h') store.mapExpanded = !store.mapExpanded;
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="stage" bind:clientWidth={width}>
  <div
    class="canvas"
    bind:this={canvasHost}
    role="img"
    aria-label="3D map of the scanned network. The table below lists the same hosts."
  ></div>
  <div class="labels" bind:this={labelHost} aria-hidden="true"></div>

  {#if failed}
    <div class="blank">3D graphics are not available on this computer. The table below has the same information.</div>
  {:else if blank}
    <EmptyMap />
  {:else}
    <div class="legend">
      <span>{legend.title}</span>
      {#each legend.items as [token, label] (label)}
        <span class="item"><i style:background="var({token})"></i>{label}</span>
      {/each}
    </div>
  {/if}

  {#if !failed && !blank}
    <div class="tools">
      <div class="seg" role="group" aria-label="Camera angle">
        <button aria-pressed={!plan} title="Perspective (P)" onclick={() => (plan = false)}>3D</button>
        <button aria-pressed={plan} title="From above (P)" onclick={() => (plan = true)}>Plan</button>
      </div>
      <button class="tool" title="Fit to window (R)" aria-label="Fit to window" onclick={() => viewport?.resetView()}>
        <Scan size={15} />
      </button>
      <button
        class="tool"
        title="Labels (L)"
        aria-label="Labels"
        aria-pressed={store.showLabels}
        onclick={() => (store.showLabels = !store.showLabels)}
      >
        <Tag size={15} />
      </button>
      <button
        class="tool"
        title="{store.mapExpanded ? 'Show table' : 'Expand map'} (H)"
        aria-label={store.mapExpanded ? 'Show table' : 'Expand map'}
        onclick={() => (store.mapExpanded = !store.mapExpanded)}
      >
        {#if store.mapExpanded}<Minimize2 size={15} />{:else}<Maximize2 size={15} />{/if}
      </button>
    </div>
  {/if}

  {#if hover}
    <div
      class={['tip', hover.x > width - 280 && 'flip']}
      style:left="{hover.x}px"
      style:top="{hover.y}px"
    >
      <strong>{hover.title}</strong>
      {#each hover.lines as line, i (i)}
        <span>{line}</span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--map-ground);
  }
  .canvas {
    position: absolute;
    inset: 0;
  }
  .canvas :global(canvas) {
    display: block;
    touch-action: none;
  }
  .labels {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  /* Map lettering: no boxes, just a halo in the ground colour so it reads over anything. */
  .labels :global(.map-label) {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    font-size: 12px;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
    text-shadow:
      0 0 3px var(--map-ground),
      0 0 3px var(--map-ground),
      0 0 5px var(--map-ground),
      0 0 5px var(--map-ground);
  }
  .labels :global(.map-label small) {
    color: var(--text-2);
    font-size: 11px;
    font-weight: 400;
  }
  .labels :global(.map-label.selected) {
    padding: 2px 0;
    border-radius: 3px;
    background: var(--accent);
    color: var(--on-accent);
    text-shadow: none;
  }
  .labels :global(.map-label.selected small) {
    color: inherit;
  }
  .labels :global(.map-axis) {
    position: absolute;
    top: 0;
    left: 0;
    padding-right: 6px;
    color: var(--text-3);
    font-size: 11px;
    white-space: nowrap;
  }

  .legend {
    position: absolute;
    left: 14px;
    bottom: 10px;
    display: flex;
    gap: 14px;
    color: var(--text-2);
    font-size: 12px;
    pointer-events: none;
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .item i {
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }

  .tools {
    position: absolute;
    top: 10px;
    right: 12px;
    display: flex;
    gap: 6px;
  }
  .tool,
  .seg {
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--surface);
  }
  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    color: var(--text-2);
  }
  .tool:hover,
  .seg button:hover {
    background: var(--hover);
  }
  .tool[aria-pressed='true'] {
    color: var(--accent-text);
  }
  .seg {
    display: flex;
    overflow: hidden;
  }
  .seg button {
    height: 26px;
    padding: 0 10px;
    border: 0;
    background: none;
    color: var(--text-2);
    font-size: 12px;
  }
  .seg button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
    font-weight: 600;
  }

  .tip {
    position: absolute;
    z-index: 5;
    display: grid;
    max-width: 300px;
    margin: 14px 0 0 14px;
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--surface);
    box-shadow: var(--shadow-pop);
    font-size: 12px;
    pointer-events: none;
  }
  .tip.flip {
    margin-left: -14px;
    transform: translateX(-100%);
  }
  .tip span {
    color: var(--text-2);
  }
  .blank {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
  }
</style>
