<script lang="ts">
  import { X, Download, Copy, Check, Radio } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onClose,
    onExport,
    onTogglePrometheus,
  }: {
    onClose: () => void;
    onExport: (format: 'html' | 'json' | 'csv' | 'md') => void;
    onTogglePrometheus: (enable: boolean, port: number) => void;
  } = $props();

  let promPort = $state(2112);
  let copied = $state(false);

  function copyUrl() {
    navigator.clipboard.writeText(store.promStatus.url);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

{#if store.modalOpen}
  <div
    class="backdrop"
    role="presentation"
    onclick={(e) => e.target === e.currentTarget && onClose()}
  >
    <div class="modal glass-accent fade-in">
      <div class="modal-head">
        <h3>CONTROL CENTER</h3>
        <button class="btn btn-ghost" style="padding:4px" onclick={onClose}><X size={16} /></button>
      </div>

      <div class="tab-bar">
        <button class:active={store.modalTab === 'scan'} onclick={() => (store.modalTab = 'scan')}>Scan Engine</button>
        <button class:active={store.modalTab === 'prometheus'} onclick={() => (store.modalTab = 'prometheus')}>Prometheus</button>
        <button class:active={store.modalTab === 'visual'} onclick={() => (store.modalTab = 'visual')}>3D Visuals</button>
        <button class:active={store.modalTab === 'export'} onclick={() => (store.modalTab = 'export')}>Export</button>
      </div>

      <div class="modal-body">
        {#if store.modalTab === 'scan'}
          <div class="grid2">
            <label class="fg">
              <span>TCP Timeout (ms)</span>
              <input class="field mono" type="number" min="200" max="3000" bind:value={store.timeoutMs} />
            </label>
            <label class="fg">
              <span>Concurrency</span>
              <input class="field mono" type="number" min="8" max="256" bind:value={store.concurrency} />
            </label>
            <label class="fg">
              <span>Custom Port Start</span>
              <input class="field mono" type="number" min="1" max="65535" bind:value={store.customStart} />
            </label>
            <label class="fg">
              <span>Custom Port End</span>
              <input class="field mono" type="number" min="1" max="65535" bind:value={store.customEnd} />
            </label>
          </div>
          <div class="toggles">
            <label><input type="checkbox" bind:checked={store.serviceDetection} /> Active Service Banner Probing</label>
            <label><input type="checkbox" bind:checked={store.tlsInspection} /> Deep TLS & X.509 Certificate Grading</label>
            <label><input type="checkbox" bind:checked={store.vulnScan} /> Embedded CVE Vulnerability Analysis</label>
            <label><input type="checkbox" bind:checked={store.osDetection} /> OS & TTL Fingerprinting</label>
            <label><input type="checkbox" bind:checked={store.scanUdp} /> Lightweight UDP Probes (53, 123, 161)</label>
            <label><input type="checkbox" bind:checked={store.scanNonResponsive} /> Include Non-Responsive Hosts</label>
          </div>
        {:else if store.modalTab === 'prometheus'}
          <div class="prom-box">
            <div class="prom-status">
              <Radio size={15} />
              <span>Metrics Server is <strong>{store.promStatus.running ? 'RUNNING' : 'STOPPED'}</strong></span>
            </div>
            <div class="prom-row">
              <input class="field mono" type="number" min="1024" max="65535" bind:value={promPort} style="width:110px" />
              <button
                class="btn {store.promStatus.running ? 'btn-danger' : 'btn-primary'}"
                onclick={() => onTogglePrometheus(!store.promStatus.running, promPort)}
              >
                {store.promStatus.running ? 'Stop Server' : 'Start Server'}
              </button>
            </div>
            <div class="url-box mono">
              <span>{store.promStatus.url}</span>
              <button class="btn btn-ghost" style="padding:4px" onclick={copyUrl}>
                {#if copied}<Check size={13} />{:else}<Copy size={13} />{/if}
              </button>
            </div>
            <p class="hint">Exposes live scan totals plus latency, jitter, packet loss, throughput, and response-time gauges in Prometheus text format.</p>
          </div>
        {:else if store.modalTab === 'visual'}
          <div class="toggles">
            <label><input type="checkbox" bind:checked={store.bloomEnabled} /> Selective UnrealBloom Post-Processing</label>
            <label><input type="checkbox" bind:checked={store.autoOrbit} /> Cinematic Auto-Orbit Camera</label>
            <label><input type="checkbox" bind:checked={store.showLabels} /> 3D Projected Host & Hop Labels</label>
            <label><input type="checkbox" bind:checked={store.starfieldVisible} /> Deep Orbital Starfield Particles</label>
          </div>
          <label class="fg" style="margin-top:12px">
            <span>Bloom Intensity ({store.bloomStrength.toFixed(2)})</span>
            <input type="range" min="0" max="1.35" step="0.05" bind:value={store.bloomStrength} style="accent-color:var(--mint)" />
          </label>
        {:else}
          <p class="hint" style="margin-top:0">Export the currently loaded fleet ({store.hosts.length} host(s)) via native save dialog:</p>
          <div class="export-grid">
            <button class="exp-card" onclick={() => onExport('html')}>
              <Download size={16} />
              <strong>HTML Report</strong>
              <span>Styled Obsidian Cartography Audit</span>
            </button>
            <button class="exp-card" onclick={() => onExport('json')}>
              <Download size={16} />
              <strong>JSON Data</strong>
              <span>Complete structured machine payload</span>
            </button>
            <button class="exp-card" onclick={() => onExport('csv')}>
              <Download size={16} />
              <strong>CSV Table</strong>
              <span>Spreadsheet & SIEM ready export</span>
            </button>
            <button class="exp-card" onclick={() => onExport('md')}>
              <Download size={16} />
              <strong>Markdown</strong>
              <span>Git & DevOps runbook summary</span>
            </button>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgba(2, 5, 10, 0.65);
    backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    z-index: 60;
  }

  .modal {
    width: 520px;
    max-width: calc(100vw - 32px);
    border-radius: 16px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .modal-head h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.18em;
    color: var(--mint);
  }

  .tab-bar {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
    background: rgba(0, 0, 0, 0.35);
    padding: 3px;
    border-radius: 10px;
  }
  .tab-bar button {
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 700;
    padding: 7px 4px;
    cursor: pointer;
  }
  .tab-bar button.active {
    background: rgba(0, 245, 180, 0.16);
    color: var(--mint);
  }

  .grid2 {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
    margin-bottom: 12px;
  }
  .fg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--text-secondary);
  }

  .toggles {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 12px;
    color: var(--text-primary);
  }
  .toggles label {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }
  .toggles input[type='checkbox'] {
    accent-color: var(--mint);
    width: 14px;
    height: 14px;
  }

  .prom-box {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .prom-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    color: var(--cyan);
  }
  .prom-row {
    display: flex;
    gap: 8px;
  }
  .url-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 11px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.42);
    border: 1px solid rgba(0, 245, 180, 0.22);
    font-size: 12px;
    color: var(--mint);
  }
  .hint {
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.45;
    margin: 4px 0 0;
  }

  .export-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
    margin-top: 10px;
  }
  .exp-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 14px;
    border-radius: 12px;
    background: rgba(3, 8, 16, 0.6);
    border: 1px solid rgba(0, 245, 180, 0.18);
    color: var(--text-primary);
    cursor: pointer;
    text-align: left;
    transition: all 150ms ease;
  }
  .exp-card:hover {
    background: rgba(0, 245, 180, 0.1);
    border-color: var(--mint);
  }
  .exp-card strong {
    font-size: 12.5px;
    margin-top: 4px;
  }
  .exp-card span {
    font-size: 10.5px;
    color: var(--text-muted);
  }
</style>
