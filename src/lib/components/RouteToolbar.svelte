<script lang="ts">
  import { cancelTrace, startTrace } from '../actions';
  import { store } from '../stores/surveyor.svelte';
</script>

<form
  class="toolbar"
  onsubmit={(e) => {
    e.preventDefault();
    void startTrace();
  }}
>
  <label class="field">
    Destination
    <input
      class="input dest"
      spellcheck="false"
      autocomplete="off"
      placeholder="Address or hostname"
      bind:value={store.routeTarget}
      disabled={store.routeRunning}
    />
  </label>
  <label class="field">
    Maximum hops
    <input class="input hops" type="number" min="5" max="35" bind:value={store.routeMaxTtl} disabled={store.routeRunning} />
  </label>
  {#if store.routeRunning}
    <button type="button" class="btn" disabled={store.routeCancelling} onclick={cancelTrace}>
      {store.routeCancelling ? 'Cancelling…' : 'Cancel trace'}
    </button>
    <span class="muted" role="status">Waiting for hop {(store.routeInfo?.hops.length ?? 0) + 1}…</span>
  {:else}
    <button type="submit" class="btn primary" disabled={!store.routeTarget.trim()}>Trace route</button>
  {/if}
</form>

<style>
  .dest {
    width: 270px;
  }
  .hops {
    width: 58px;
    text-align: right;
  }
</style>
