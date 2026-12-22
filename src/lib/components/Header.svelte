<script lang="ts">
  import { ChevronDown, Settings } from 'lucide-svelte';
  import { clearHosts, exportReport, setView, type ReportFormat } from '../actions';
  import { plural } from '../format';
  import { store } from '../stores/surveyor.svelte';
  import type { View } from '../types';
  import Popover from './Popover.svelte';

  const views: Array<{ id: View; label: string }> = [
    { id: 'network', label: 'Network' },
    { id: 'findings', label: 'Findings' },
    { id: 'changes', label: 'Changes' },
    { id: 'performance', label: 'Performance' },
    { id: 'route', label: 'Route' },
  ];

  const formats: Array<{ id: ReportFormat; label: string; hint: string }> = [
    { id: 'html', label: 'HTML report', hint: 'Formatted for reading and printing' },
    { id: 'csv', label: 'CSV', hint: 'One row per host, for spreadsheets' },
    { id: 'json', label: 'JSON', hint: 'Everything, for other tools' },
    { id: 'md', label: 'Markdown', hint: 'For wikis and tickets' },
  ];
</script>

<header>
  <div class="brand">
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 2.6 18 16.6H2Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
      <circle cx="10" cy="12" r="1.8" fill="currentColor" />
    </svg>
    <span>Surveyor</span>
  </div>

  <nav aria-label="Views">
    {#each views as v, i (v.id)}
      <button
        aria-current={store.view === v.id ? 'page' : undefined}
        title="{v.label} ({i + 1})"
        onclick={() => setView(v.id)}
      >
        {v.label}
        {#if v.id === 'findings' && store.findings.length > 0}
          <span class="count">{store.findings.length}</span>
        {/if}
      </button>
    {/each}
  </nav>

  <div class="tools">
    {#if store.isSample}
      <span class="sample">
        Showing sample data
        <button class="link" onclick={clearHosts}>Clear</button>
      </span>
    {/if}
    <Popover align="end" width={270}>
      {#snippet trigger({ open, toggle })}
        <button class="btn quiet" aria-expanded={open} disabled={store.hosts.length === 0} onclick={toggle}>
          Export <ChevronDown size={14} />
        </button>
      {/snippet}
      {#snippet children(close)}
        <div class="menu">
          <p>Export {plural(store.hosts.length, 'host')}</p>
          {#each formats as f (f.id)}
            <button
              onclick={() => {
                close();
                void exportReport(f.id);
              }}
            >
              {f.label}
              <small>{f.hint}</small>
            </button>
          {/each}
        </div>
      {/snippet}
    </Popover>
    <button class="btn quiet icon" title="Settings" aria-label="Settings" onclick={() => (store.dialog = 'settings')}>
      <Settings size={16} />
    </button>
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: stretch;
    height: 44px;
    padding: 0 8px 0 14px;
    border-bottom: 1px solid var(--line);
    background: var(--bg);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-right: 22px;
    font: 600 15px/1 var(--font-display);
  }
  .brand svg {
    color: var(--accent-text);
  }
  nav {
    display: flex;
  }
  nav button {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 13px;
    border: 0;
    background: none;
    color: var(--text-2);
  }
  nav button:hover {
    color: var(--text);
  }
  nav button:focus-visible {
    outline-offset: -3px;
  }
  nav button[aria-current] {
    color: var(--text);
    font-weight: 600;
  }
  nav button[aria-current]::after {
    content: '';
    position: absolute;
    inset: auto 13px -1px;
    height: 2px;
    background: var(--accent);
  }
  .count {
    color: var(--text-3);
    font-weight: 400;
  }
  .tools {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
  }
  .sample {
    margin-right: 10px;
    padding: 3px 9px;
    border-radius: 4px;
    background: var(--warning-soft);
    color: var(--text-2);
    font-size: 12px;
  }
  .sample button {
    margin-left: 6px;
  }
  .menu {
    padding: 6px;
  }
  .menu p {
    padding: 4px 8px 6px;
    color: var(--text-3);
    font-size: 12px;
  }
  .menu button {
    display: block;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 4px;
    background: none;
    text-align: left;
  }
  .menu button:hover {
    background: var(--hover);
  }
  .menu small {
    display: block;
    color: var(--text-3);
    font-size: 12px;
  }
</style>
