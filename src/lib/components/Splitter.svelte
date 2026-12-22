<script lang="ts">
  /** Drag, or focus and use the arrow keys, to share space between the map and the table. */
  let { value = $bindable() }: { value: number } = $props();

  const clamp = (v: number) => Math.max(0.25, Math.min(0.8, v));

  function onDown(e: PointerEvent) {
    const bar = e.currentTarget as HTMLElement;
    const parent = bar.parentElement!.getBoundingClientRect();
    bar.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => (value = clamp((m.clientY - parent.top) / parent.height));
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', () => bar.removeEventListener('pointermove', move), { once: true });
  }

  function onKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowUp' ? -0.03 : e.key === 'ArrowDown' ? 0.03 : 0;
    if (!step) return;
    e.preventDefault();
    value = clamp(value + step);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  role="separator"
  aria-orientation="horizontal"
  aria-label="Resize map"
  aria-valuenow={Math.round(value * 100)}
  tabindex="0"
  onpointerdown={onDown}
  onkeydown={onKey}
></div>

<style>
  div {
    position: relative;
    z-index: 4;
    flex: none;
    height: 1px;
    background: var(--line);
    cursor: row-resize;
    touch-action: none;
  }
  div::after {
    content: '';
    position: absolute;
    inset: -4px 0;
  }
  div:hover,
  div:active {
    background: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
</style>
