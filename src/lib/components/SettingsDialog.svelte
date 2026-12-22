<script lang="ts">
  import { toggleExporter } from '../actions';
  import { store } from '../stores/surveyor.svelte';
  import { applyTheme } from '../theme';
  import type { ThemePreference } from '../types';
  import Dialog from './Dialog.svelte';

  const themes: Array<{ id: ThemePreference; label: string }> = [
    { id: 'system', label: 'Same as Windows' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
  ];
  const keys = [
    ['1 to 5', 'Switch view'],
    ['R', 'Fit the map to the window'],
    ['P', 'Switch between 3D and plan'],
    ['L', 'Show or hide labels'],
    ['H', 'Expand the map'],
    ['Esc', 'Close the details panel'],
  ];

  let port = $state(store.promStatus.port);
  let busy = $state(false);
  let error = $state('');
  let copied = $state(false);

  async function toggle() {
    busy = true;
    error = '';
    try {
      await toggleExporter(!store.promStatus.running, port);
    } catch (err) {
      error = `The exporter could not start on port ${port}. ${String(err)}`;
    } finally {
      busy = false;
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(store.promStatus.url);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<Dialog title="Settings" onclose={() => (store.dialog = null)}>
  <section>
    <h3>Appearance</h3>
    <div class="themes" role="radiogroup" aria-label="Theme">
      {#each themes as t (t.id)}
        <label class="check">
          <input
            type="radio"
            name="theme"
            checked={store.theme === t.id}
            onchange={() => {
              store.theme = t.id;
              store.resolvedTheme = applyTheme(t.id);
            }}
          />
          {t.label}
        </label>
      {/each}
    </div>
    <label class="check"><input type="checkbox" bind:checked={store.showLabels} />Show labels on the map</label>
  </section>

  <section>
    <h3>Metrics exporter</h3>
    <p>Serves scan totals and connection-test results to Prometheus, on this computer only.</p>
    <div class="row">
      <label class="field">
        Port
        <input class="input" type="number" min="1024" max="65535" bind:value={port} disabled={store.promStatus.running || busy} />
      </label>
      <button class={['btn', !store.promStatus.running && 'primary']} disabled={busy} onclick={toggle}>
        {store.promStatus.running ? 'Stop exporter' : 'Start exporter'}
      </button>
    </div>
    {#if store.promStatus.running}
      <div class="row url">
        <span class="code selectable">{store.promStatus.url}</span>
        <button class="btn small" onclick={copy}>{copied ? 'Copied' : 'Copy address'}</button>
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </section>

  <section>
    <h3>Keyboard shortcuts</h3>
    <dl>
      {#each keys as [k, v] (k)}
        <dt>{k}</dt>
        <dd>{v}</dd>
      {/each}
    </dl>
  </section>
</Dialog>

<style>
  section + section {
    margin-top: 20px;
    padding-top: 18px;
    border-top: 1px solid var(--line);
  }
  h3 {
    margin-bottom: 8px;
    font-size: 13px;
    font-weight: 600;
  }
  p {
    color: var(--text-2);
  }
  .themes {
    display: flex;
    gap: 22px;
    margin-bottom: 10px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 12px;
  }
  .row .input {
    width: 80px;
  }
  .url {
    justify-content: space-between;
    padding: 6px 6px 6px 10px;
    border-radius: 4px;
    background: var(--surface-2);
  }
  .error {
    margin-top: 10px;
    color: var(--danger-text);
  }
  dl {
    display: grid;
    grid-template-columns: 64px 1fr;
    gap: 5px 12px;
  }
  dt {
    font-weight: 600;
  }
  dd {
    color: var(--text-2);
  }
</style>
