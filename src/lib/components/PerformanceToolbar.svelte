<script lang="ts">
  import { startTraffic, stopTraffic } from '../actions';
  import { store } from '../stores/surveyor.svelte';
</script>

<form
  class="toolbar"
  onsubmit={(e) => {
    e.preventDefault();
    void startTraffic();
  }}
>
  <label class="field">
    Target
    <input
      class="input target"
      spellcheck="false"
      autocomplete="off"
      placeholder="Address or hostname"
      bind:value={store.trafficTarget}
      disabled={store.trafficRunning}
    />
  </label>
  <label class="field">
    Port
    <input
      class="input port"
      inputmode="numeric"
      placeholder="Automatic"
      bind:value={store.trafficPort}
      disabled={store.trafficRunning}
    />
  </label>
  <label class="field">
    Duration
    <select class="input" bind:value={store.trafficDuration} disabled={store.trafficRunning}>
      <option value={15}>15 seconds</option>
      <option value={30}>30 seconds</option>
      <option value={60}>1 minute</option>
      <option value={180}>3 minutes</option>
      <option value={300}>5 minutes</option>
      <option value={0}>Until stopped</option>
    </select>
  </label>
  {#if store.trafficRunning}
    <button type="button" class="btn" disabled={store.trafficStopping} onclick={stopTraffic}>
      {store.trafficStopping ? 'Stopping…' : 'Stop test'}
    </button>
  {:else}
    <button type="submit" class="btn primary" disabled={!store.trafficTarget.trim()}>Start test</button>
  {/if}
</form>

<style>
  .target {
    width: 230px;
  }
  .port {
    width: 88px;
  }
</style>
