<script lang="ts">
  import { X, Activity, Route, ShieldAlert, Lock, Terminal, ChevronDown, ChevronRight } from 'lucide-svelte';
  import { store } from '../stores/surveyor.svelte';

  let {
    onLaunchTraffic,
    onLaunchRoute,
    onClose,
  }: {
    onLaunchTraffic: (ip: string, port?: number) => void;
    onLaunchRoute: (ip: string) => void;
    onClose: () => void;
  } = $props();

  let activeTab = $state<'ports' | 'tls' | 'vulns'>('ports');
  let expandedPort = $state<number | null>(null);

  const tlsPorts = $derived(store.selectedHost?.ports.filter((p) => p.tls !== null) ?? []);

  function riskColor(score: number): string {
    if (score >= 65) return '#ff3b6b';
    if (score >= 30) return '#ffb020';
    return '#00f5b4';
  }

  function gradeTone(grade: string): string {
    if (grade === 'A+' || grade === 'A') return 'mint';
    if (grade === 'B') return 'cyan';
    if (grade === 'C') return 'amber';
    return 'crimson';
  }

  function sevTone(sev: string): string {
    if (sev === 'critical' || sev === 'high') return 'crimson';
    if (sev === 'medium') return 'amber';
    if (sev === 'low') return 'cyan';
    return '';
  }

  const gaugeDash = $derived.by(() => {
    const score = store.selectedHost?.riskScore ?? 0;
    const circ = 2 * Math.PI * 24;
    return `${(score / 100) * circ} ${circ}`;
  });
</script>

{#if store.selectedHost}
  {@const host = store.selectedHost}
  <aside class="inspector glass-accent fade-in">
    <div class="insp-head">
      <div class="title-col">
        <div class="ip-row">
          <span class="host-ip mono">{host.ip}</span>
          <span class="pill {host.online ? 'mint' : 'crimson'}">{host.online ? 'ONLINE' : 'OFFLINE'}</span>
        </div>
        <div class="hostname">{host.hostname ?? 'No reverse PTR record'}</div>
      </div>

      <div class="gauge" title="Computed Risk Index (0–100)">
        <svg width="58" height="58" viewBox="0 0 58 58">
          <circle cx="29" cy="29" r="24" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="4" />
          <circle
            cx="29"
            cy="29"
            r="24"
            fill="none"
            stroke={riskColor(host.riskScore)}
            stroke-width="4"
            stroke-linecap="round"
            stroke-dasharray={gaugeDash}
            transform="rotate(-90 29 29)"
          />
        </svg>
        <div class="gauge-val mono" style="color: {riskColor(host.riskScore)}">
          {host.riskScore.toFixed(0)}
        </div>
      </div>

      <button class="btn btn-ghost close-btn" onclick={onClose} title="Close (Esc)">
        <X size={15} />
      </button>
    </div>

    <div class="meta-strip">
      <span class="pill cyan">{host.deviceType}</span>
      <span class="pill">{host.osGuess}</span>
      {#if host.ttl !== null}
        <span class="pill">TTL {host.ttl}</span>
      {/if}
      <span class="pill mint">{host.latencyMs.toFixed(1)} ms</span>
    </div>

    {#if host.mac}
      <div class="mac-line mono">
        MAC {host.mac} {host.vendor ? `· ${host.vendor}` : ''}
      </div>
    {/if}

    <div class="quick-actions">
      <button class="btn btn-primary" style="flex:1" onclick={() => onLaunchTraffic(host.ip, host.ports[0]?.port)}>
        <Activity size={13} />
        Traffic Test
      </button>
      <button class="btn" style="flex:1" onclick={() => onLaunchRoute(host.ip)}>
        <Route size={13} />
        Trace Route
      </button>
    </div>

    <div class="tabs">
      <button class="tab" class:active={activeTab === 'ports'} onclick={() => (activeTab = 'ports')}>
        Ports ({host.ports.length})
      </button>
      <button class="tab" class:active={activeTab === 'tls'} onclick={() => (activeTab = 'tls')}>
        TLS ({tlsPorts.length})
      </button>
      <button class="tab" class:active={activeTab === 'vulns'} onclick={() => (activeTab = 'vulns')}>
        CVEs ({host.vulnerabilities.length})
      </button>
    </div>

    <div class="tab-body scroll-y">
      {#if activeTab === 'ports'}
        {#if host.ports.length === 0}
          <div class="empty">No open TCP/UDP ports discovered.</div>
        {:else}
          {#each host.ports as p (p.port + p.protocol)}
            <div class="port-card">
              <button
                class="port-head"
                onclick={() => (expandedPort = expandedPort === p.port ? null : p.port)}
              >
                <span class="port-num mono">{p.port}</span>
                <span class="pill">{p.protocol}</span>
                <div class="svc-info">
                  <div class="svc-name">{p.service.toUpperCase()}</div>
                  <div class="svc-ver">{[p.product, p.version].filter(Boolean).join(' ') || p.category}</div>
                </div>
                <span class="rtt mono">{p.responseTimeMs.toFixed(1)}ms</span>
                {#if expandedPort === p.port}
                  <ChevronDown size={13} />
                {:else}
                  <ChevronRight size={13} />
                {/if}
              </button>
              {#if expandedPort === p.port}
                <div class="port-detail">
                  {#if p.banner}
                    <div class="detail-label"><Terminal size={10} /> BANNER</div>
                    <pre class="banner mono">{p.banner}</pre>
                  {/if}
                  {#if Object.keys(p.headers).length > 0}
                    <div class="detail-label">HEADERS</div>
                    <div class="headers">
                      {#each Object.entries(p.headers) as [k, v]}
                        <div class="hdr-row mono">
                          <span class="hdr-k">{k}:</span>
                          <span class="hdr-v">{v}</span>
                        </div>
                      {/each}
                    </div>
                  {/if}
                  <button
                    class="btn"
                    style="width:100%;margin-top:6px;font-size:11px"
                    onclick={() => onLaunchTraffic(host.ip, p.port)}
                  >
                    <Activity size={11} /> Probe Port {p.port} Live
                  </button>
                </div>
              {/if}
            </div>
          {/each}
        {/if}
      {:else if activeTab === 'tls'}
        {#if tlsPorts.length === 0}
          <div class="empty">No TLS endpoints inspected on this host.</div>
        {:else}
          {#each tlsPorts as p (p.port)}
            {@const tls = p.tls!}
            <div class="tls-card">
              <div class="tls-head">
                <div class="tls-title">
                  <Lock size={13} />
                  <span class="mono">:{p.port}</span>
                  <span>{tls.protocolVersion}</span>
                </div>
                <span class="pill {gradeTone(tls.grade)}">GRADE {tls.grade}</span>
              </div>
              <div class="tls-grid">
                <div><span>Subject CN</span><strong class="mono">{tls.subjectCn}</strong></div>
                <div><span>Issuer</span><strong class="mono">{tls.issuerCn}</strong></div>
                <div><span>Cipher</span><strong class="mono">{tls.cipherSuite}</strong></div>
                <div><span>Validity</span><strong class="mono">{tls.notBefore} → {tls.notAfter}</strong></div>
              </div>
              <div class="tls-flags">
                <span class="pill {tls.expired ? 'crimson' : tls.daysUntilExpiry <= 14 ? 'amber' : 'mint'}">
                  {tls.expired ? 'EXPIRED' : `${tls.daysUntilExpiry}d left`}
                </span>
                {#if tls.selfSigned}
                  <span class="pill amber">Self-Signed</span>
                {/if}
              </div>
            </div>
          {/each}
        {/if}
      {:else}
        {#if host.vulnerabilities.length === 0}
          <div class="empty mint-text">Zero known CVEs or risky exposures flagged.</div>
        {:else}
          {#each host.vulnerabilities as v (v.id + (v.port ?? ''))}
            <div class="vuln-card {sevTone(v.severity)}">
              <div class="vuln-head">
                <span class="vuln-id mono">
                  <ShieldAlert size={12} />
                  {v.id}
                </span>
                <span class="pill {sevTone(v.severity)}">{v.severity} · {v.cvss.toFixed(1)}</span>
              </div>
              <div class="vuln-title">{v.title}</div>
              <p class="vuln-desc">{v.description}</p>
              <div class="vuln-rem">Fix: {v.remediation}</div>
              {#if v.exploitAvailable}
                <span class="pill crimson" style="margin-top:6px">Known Exploit</span>
              {/if}
            </div>
          {/each}
        {/if}
      {/if}
    </div>
  </aside>
{/if}

<style>
  .inspector {
    position: fixed;
    right: 14px;
    top: 86px;
    bottom: 86px;
    width: 356px;
    border-radius: 14px;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    z-index: 32;
  }

  .insp-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .title-col {
    flex: 1;
    min-width: 0;
  }
  .ip-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .host-ip {
    font-size: 17px;
    font-weight: 700;
  }
  .hostname {
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-top: 2px;
  }

  .gauge {
    position: relative;
    width: 58px;
    height: 58px;
    flex-shrink: 0;
  }
  .gauge-val {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 800;
  }

  .close-btn {
    padding: 4px;
    align-self: flex-start;
  }

  .meta-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .mac-line {
    font-size: 10px;
    color: var(--text-muted);
    background: rgba(255, 255, 255, 0.03);
    padding: 4px 8px;
    border-radius: 6px;
  }

  .quick-actions {
    display: flex;
    gap: 8px;
  }

  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    background: rgba(0, 0, 0, 0.32);
    padding: 3px;
    border-radius: 9px;
  }

  .tab {
    padding: 6px 4px;
    border: none;
    border-radius: 7px;
    background: transparent;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    transition: all 140ms ease;
  }
  .tab:hover {
    color: var(--text-primary);
  }
  .tab.active {
    background: rgba(0, 245, 180, 0.14);
    color: var(--mint);
  }

  .tab-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 2px;
  }

  .empty {
    font-size: 12px;
    color: var(--text-muted);
    text-align: center;
    padding: 28px 12px;
  }
  .mint-text {
    color: var(--mint);
  }

  .port-card {
    background: rgba(3, 8, 16, 0.56);
    border: 1px solid rgba(255, 255, 255, 0.07);
    border-radius: 10px;
    overflow: hidden;
  }
  .port-head {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 9px 10px;
    background: transparent;
    border: none;
    color: var(--text-primary);
    cursor: pointer;
    text-align: left;
  }
  .port-head:hover {
    background: rgba(255, 255, 255, 0.03);
  }
  .port-num {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--mint);
    min-width: 40px;
  }
  .svc-info {
    flex: 1;
    min-width: 0;
  }
  .svc-name {
    font-size: 11px;
    font-weight: 700;
  }
  .svc-ver {
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rtt {
    font-size: 10px;
    color: var(--text-secondary);
  }

  .port-detail {
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    padding: 9px 10px;
    background: rgba(0, 0, 0, 0.25);
  }
  .detail-label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.12em;
    color: var(--cyan);
    margin-bottom: 4px;
  }
  .banner {
    margin: 0 0 8px 0;
    padding: 6px 8px;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.45);
    font-size: 10px;
    color: #c8e9e4;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .hdr-row {
    font-size: 9.5px;
    display: flex;
    gap: 5px;
    margin-bottom: 2px;
  }
  .hdr-k { color: var(--text-muted); }
  .hdr-v { color: var(--text-primary); word-break: break-all; }

  .tls-card {
    background: rgba(3, 8, 16, 0.56);
    border: 1px solid rgba(157, 108, 255, 0.22);
    border-radius: 10px;
    padding: 10px;
  }
  .tls-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
  }
  .tls-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    color: #c9b2ff;
  }
  .tls-grid {
    display: grid;
    gap: 5px;
    font-size: 10.5px;
    margin-bottom: 8px;
  }
  .tls-grid div {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .tls-grid span {
    color: var(--text-muted);
  }
  .tls-grid strong {
    text-align: right;
    word-break: break-all;
    font-weight: 500;
  }
  .tls-flags {
    display: flex;
    gap: 6px;
  }

  .vuln-card {
    background: rgba(255, 59, 107, 0.06);
    border: 1px solid rgba(255, 59, 107, 0.22);
    border-left: 3px solid var(--crimson);
    border-radius: 9px;
    padding: 10px;
  }
  .vuln-card.amber {
    background: rgba(255, 176, 32, 0.06);
    border-color: rgba(255, 176, 32, 0.24);
    border-left-color: var(--amber);
  }
  .vuln-card.cyan {
    background: rgba(0, 212, 255, 0.05);
    border-color: rgba(0, 212, 255, 0.2);
    border-left-color: var(--cyan);
  }
  .vuln-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .vuln-id {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 700;
    color: var(--text-primary);
  }
  .vuln-title {
    font-size: 11.5px;
    font-weight: 700;
    margin-top: 5px;
  }
  .vuln-desc {
    margin: 4px 0 6px 0;
    font-size: 10.5px;
    color: var(--text-secondary);
    line-height: 1.4;
  }
  .vuln-rem {
    font-size: 10px;
    color: var(--mint);
    line-height: 1.35;
  }
</style>
