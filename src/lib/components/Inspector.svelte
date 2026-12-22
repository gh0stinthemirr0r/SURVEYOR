<script lang="ts">
  import { ChevronRight, X } from 'lucide-svelte';
  import { slide } from 'svelte/transition';
  import { selectHost, testHost, traceHost } from '../actions';
  import {
    dateTime,
    deviceLabel,
    hostName,
    ms,
    portProduct,
    RISK_LABEL,
    RISK_VAR,
    riskBand,
    SEVERITY_LABEL,
    severityRank,
  } from '../format';
  import { findingKey, store } from '../stores/surveyor.svelte';
  import type { HostScanResult, PortInfo, TlsInfo } from '../types';
  import Severity from './Severity.svelte';

  let { host, note = '' }: { host: HostScanResult; note?: string } = $props();

  let openPort = $state<string | null>(null);
  let body: HTMLDivElement;

  const portKey = (p: PortInfo) => `${p.port}/${p.protocol}`;
  const band = $derived(riskBand(host.riskScore));
  const findings = $derived(
    [...host.vulnerabilities].sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || b.cvss - a.cvss),
  );
  const facts = $derived(
    [
      ['Address', host.ip],
      ['Full name', host.hostname && host.hostname !== hostName(host) ? host.hostname : null],
      ['Type', deviceLabel(host.deviceType)],
      ['System', host.osGuess],
      ['Hardware', [host.vendor, host.mac].filter(Boolean).join(', ')],
      ['Latency', host.online ? ms(host.latencyMs) + (host.packetLossPct > 0 ? `, ${host.packetLossPct}% lost` : '') : 'Offline'],
      ['TTL', host.ttl],
      ['Scanned', dateTime(host.scannedAt)],
    ].filter(([, v]) => v !== null && v !== ''),
  );

  function tlsNote(t: TlsInfo): { text: string; bad: boolean } {
    if (t.expired) return { text: `Expired ${Math.abs(t.daysUntilExpiry)} days ago`, bad: true };
    return { text: `${t.daysUntilExpiry} days left`, bad: t.daysUntilExpiry <= 14 };
  }

  const ip = $derived(host.ip);
  $effect(() => {
    void ip;
    openPort = null;
  });
  $effect(() => {
    const key = store.selectedFinding;
    if (!key) return void body?.scrollTo({ top: 0 });
    body?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
  });
</script>

<aside aria-label="Host details">
  <div class="head">
    <h2 class="selectable" title={host.hostname ?? host.ip}>{hostName(host)}</h2>
    <button class="btn quiet icon small" title="Close (Esc)" aria-label="Close" onclick={() => selectHost(null)}>
      <X size={15} />
    </button>
  </div>

  <div class="scroll" bind:this={body}>
    {#if note}<p class="note">{note}</p>{/if}
    <section class="risk">
      <div class="score">
        <strong>{Math.round(host.riskScore)}</strong>
        <span>of 100</span>
        <b>{RISK_LABEL[band]}</b>
      </div>
      <div class="meter"><i style:width="{host.riskScore}%" style:background={RISK_VAR[band]}></i></div>
    </section>

    <section>
      <dl class="facts selectable">
        {#each facts as [k, v] (k)}
          <dt>{k}</dt>
          <dd>{v}</dd>
        {/each}
      </dl>
      <div class="actions">
        <button class="btn" onclick={() => testHost(host.ip, host.ports.find((p) => p.protocol === 'tcp')?.port)}>
          Test connection
        </button>
        <button class="btn" onclick={() => traceHost(host.ip)}>Trace route</button>
      </div>
    </section>

    <section>
      <h3>Findings <span>{findings.length}</span></h3>
      {#each findings as v (findingKey(host.ip, v))}
        <article data-key={findingKey(host.ip, v)} class={[store.selectedFinding === findingKey(host.ip, v) && 'current']}>
          <div class="meta">
            <Severity value={v.severity} label="{SEVERITY_LABEL[v.severity]}, CVSS {v.cvss.toFixed(1)}" />
            {#if v.port}<span>Port {v.port}</span>{/if}
          </div>
          <h4>{v.title}</h4>
          <p class="selectable">{v.description}</p>
          <p class="selectable"><b>Fix:</b> {v.remediation}</p>
          <p class="ref selectable">{v.id}{v.exploitAvailable ? '. An exploit is publicly known.' : ''}</p>
        </article>
      {:else}
        <p class="none">No known vulnerabilities or risky exposures.</p>
      {/each}
    </section>

    <section>
      <h3>Open ports <span>{host.ports.length}</span></h3>
      {#each host.ports as p (portKey(p))}
        <div class="port">
          <button aria-expanded={openPort === portKey(p)} onclick={() => (openPort = openPort === portKey(p) ? null : portKey(p))}>
            <ChevronRight size={14} class="chev" />
            <strong>{p.port}</strong>
            <span class="svc">
              {p.service}
              {#if portProduct(p)}<small>{portProduct(p)}</small>{/if}
            </span>
            {#if p.tls}<span class={['tls', (p.tls.expired || p.tls.grade >= 'C') && 'bad']}>TLS {p.tls.grade}</span>{/if}
          </button>
          {#if openPort === portKey(p)}
            <div class="detail" transition:slide={{ duration: 140 }}>
              <dl class="facts selectable">
                <dt>Protocol</dt>
                <dd>{p.protocol.toUpperCase()}</dd>
                <dt>Response</dt>
                <dd>{ms(p.responseTimeMs)}</dd>
                {#if p.tls}
                  <dt>TLS version</dt>
                  <dd>{p.tls.protocolVersion}</dd>
                  <dt>Cipher</dt>
                  <dd>{p.tls.cipherSuite}</dd>
                  <dt>Issued to</dt>
                  <dd>{p.tls.subjectCn}</dd>
                  <dt>Issued by</dt>
                  <dd>{p.tls.issuerCn}{p.tls.selfSigned ? ' (self-signed)' : ''}</dd>
                  <dt>Valid</dt>
                  <dd>
                    {p.tls.notBefore} to {p.tls.notAfter}<br />
                    <span class={[tlsNote(p.tls).bad && 'bad']}>{tlsNote(p.tls).text}</span>
                  </dd>
                {/if}
              </dl>
              {#if p.banner}
                <h5>Response</h5>
                <pre class="code selectable">{p.banner}</pre>
              {/if}
              {#if Object.keys(p.headers).length > 0}
                <h5>HTTP headers</h5>
                <pre class="code selectable">{Object.entries(p.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
              {/if}
              {#if p.protocol === 'tcp'}
                <button class="btn small" onclick={() => testHost(host.ip, p.port)}>Test port {p.port}</button>
              {/if}
            </div>
          {/if}
        </div>
      {:else}
        <p class="none">No open ports were found.</p>
      {/each}
    </section>
  </div>
</aside>

<style>
  aside {
    display: flex;
    flex-direction: column;
    flex: none;
    width: 352px;
    border-left: 1px solid var(--line);
    background: var(--surface);
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 50px;
    padding: 0 10px 0 16px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font: 600 17px/1.3 var(--font-display);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .scroll {
    flex: 1;
    overflow-y: auto;
  }
  .note {
    padding: 9px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text-2);
  }
  section {
    padding: 14px 16px;
  }
  section + section {
    border-top: 1px solid var(--line);
  }
  .score {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }
  .score b {
    margin-left: auto;
    font-weight: 600;
  }
  .risk strong {
    font: 600 26px/1.1 var(--font-display);
  }
  .risk span {
    color: var(--text-2);
  }
  .meter {
    height: 6px;
    margin-top: 8px;
    border-radius: 3px;
    background: var(--line);
    overflow: hidden;
  }
  .meter i {
    display: block;
    height: 100%;
    border-radius: 3px;
  }
  .facts {
    display: grid;
    grid-template-columns: 82px 1fr;
    gap: 5px 10px;
  }
  dt {
    color: var(--text-2);
  }
  dd {
    overflow-wrap: anywhere;
  }
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 14px;
  }
  h3 {
    margin-bottom: 8px;
    font-size: 13px;
    font-weight: 600;
  }
  h3 span {
    margin-left: 4px;
    color: var(--text-3);
    font-weight: 400;
  }
  article {
    margin: 0 -16px;
    padding: 10px 16px;
  }
  article + article {
    border-top: 1px solid var(--line);
  }
  article.current {
    background: var(--accent-soft);
  }
  .meta {
    display: flex;
    justify-content: space-between;
    color: var(--text-2);
    font-size: 12px;
  }
  h4 {
    margin: 3px 0 4px;
    font-size: 13px;
    font-weight: 600;
  }
  article p {
    color: var(--text-2);
  }
  article p + p {
    margin-top: 5px;
  }
  article b {
    color: var(--text);
    font-weight: 600;
  }
  article .ref {
    color: var(--text-3);
    font-size: 12px;
  }
  .none {
    color: var(--text-3);
  }
  .port {
    margin: 0 -8px;
  }
  .port > button {
    display: grid;
    grid-template-columns: 16px 46px 1fr auto;
    align-items: baseline;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: none;
    text-align: left;
  }
  .port > button:hover {
    background: var(--hover);
  }
  .port :global(.chev) {
    align-self: center;
    color: var(--text-3);
    transition: transform 140ms var(--ease);
  }
  .port > button[aria-expanded='true'] :global(.chev) {
    transform: rotate(90deg);
  }
  .port strong {
    font-weight: 600;
  }
  .svc small {
    margin-left: 6px;
    color: var(--text-3);
    font-size: 12px;
  }
  .tls {
    color: var(--text-2);
    font-size: 12px;
  }
  .bad {
    color: var(--danger-text);
  }
  .detail {
    padding: 4px 8px 14px 24px;
  }
  h5 {
    margin: 12px 0 4px;
    color: var(--text-2);
    font-size: 12px;
    font-weight: 500;
  }
  pre {
    margin: 0;
    padding: 7px 9px;
    border-radius: 4px;
    background: var(--surface-2);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .detail .btn {
    margin-top: 12px;
  }
</style>
