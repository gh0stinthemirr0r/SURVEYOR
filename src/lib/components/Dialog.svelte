<script lang="ts">
  import { X } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  let { title, width = 520, onclose, children }: { title: string; width?: number; onclose: () => void; children: Snippet } =
    $props();

  let el: HTMLDialogElement;

  $effect(() => {
    el.showModal();
    return () => el.close();
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={el}
  style:width="{width}px"
  aria-labelledby="dialog-title"
  {onclose}
  onclick={(e) => e.target === el && onclose()}
>
  <div class="head">
    <h2 id="dialog-title">{title}</h2>
    <button class="btn quiet icon small" aria-label="Close" title="Close (Esc)" onclick={onclose}><X size={15} /></button>
  </div>
  <div class="body">{@render children()}</div>
</dialog>

<style>
  dialog {
    max-width: calc(100vw - 40px);
    max-height: calc(100vh - 60px);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-pop);
    overflow: hidden;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  dialog::backdrop {
    background: rgb(12 18 22 / 0.4);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 12px 20px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    font: 600 16px/1.3 var(--font-display);
  }
  .body {
    padding: 18px 20px 20px;
    overflow-y: auto;
  }
</style>
