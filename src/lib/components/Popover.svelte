<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    trigger,
    children,
    align = 'start',
    side = 'below',
    width,
  }: {
    trigger: Snippet<[{ open: boolean; toggle: () => void }]>;
    children: Snippet<[() => void]>;
    align?: 'start' | 'end';
    side?: 'below' | 'above';
    width?: number;
  } = $props();

  let open = $state(false);
  let root: HTMLDivElement;

  const close = () => (open = false);

  function onOutside(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) close();
  }

  function onKey(e: KeyboardEvent) {
    if (!open || e.key !== 'Escape') return;
    e.stopPropagation();
    close();
    root.querySelector<HTMLElement>('button')?.focus();
  }
</script>

<svelte:window onpointerdowncapture={onOutside} />

<div class="root" bind:this={root} onkeydown={onKey} role="presentation">
  {@render trigger({ open, toggle: () => (open = !open) })}
  {#if open}
    <div class={['panel', align, side]} style:width={width ? `${width}px` : undefined}>
      {@render children(close)}
    </div>
  {/if}
</div>

<style>
  .root {
    position: relative;
  }
  .panel {
    position: absolute;
    z-index: 30;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    box-shadow: var(--shadow-pop);
  }
  .below {
    top: calc(100% + 6px);
  }
  .above {
    bottom: calc(100% + 6px);
  }
  .start {
    left: 0;
  }
  .end {
    right: 0;
  }
</style>
