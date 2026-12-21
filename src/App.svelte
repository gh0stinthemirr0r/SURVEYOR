<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import type { UnlistenFn } from '@tauri-apps/api/event';
  import { api } from './lib/api';
  import { store } from './lib/stores/surveyor.svelte';
  import { SurveyorScene } from './lib/three/SurveyorScene';
  import type { PortPreset, ViewMode } from './lib/types';

  import TopCommandBar from './lib/components/TopCommandBar.svelte';
  import LeftTelemetryRail from './lib/components/LeftTelemetryRail.svelte';
  import HostInspector from './lib/components/HostInspector.svelte';
  import TrafficControlPanel from './lib/components/TrafficControlPanel.svelte';
  import RouteControlPanel from './lib/components/RouteControlPanel.svelte';
  import DiffMatrixPanel from './lib/components/DiffMatrixPanel.svelte';
  import ModeDock from './lib/components/ModeDock.svelte';
  import CanvasLabels from './lib/components/CanvasLabels.svelte';
  import SettingsExportModal from './lib/components/SettingsExportModal.svelte';

  let canvasHost: HTMLDivElement;
  let scene: SurveyorScene | null = null;
  let unlisteners: UnlistenFn[] = [];

  function buildPreset(): PortPreset {
    if (store.presetKind === 'custom') {
      return { custom: { start: store.customStart, end: store.customEnd } };
    }
    return store.presetKind;
  }

  function selectHost(ip: string | null) {
    store.selectedHostIp = ip;
    scene?.setSelectedHost(ip);
    if (ip) {
      scene?.focusHost(ip);
    }
  }

  function setMode(mode: ViewMode) {
    store.mode = mode;
    scene?.setMode(mode);
  }

  async function startScan() {
    if (!store.targetInput.trim() || store.scanning) return;
    store.scanning = true;
    store.scanProgress = null;
    store.hosts = [];
    store.selectedHostIp = null;
    scene?.setHosts([]);
    scene?.setScanning(true);
    setMode('topology');
    store.pushLog(`Survey initiated -> ${store.targetInput}`, 'cyan');

    try {
      const res = await api.startScan({
        targets: store.targetInput,
        portPreset: buildPreset(),
        timeoutMs: store.timeoutMs,
        concurrency: store.concurrency,
        scanUdp: store.scanUdp,
        serviceDetection: store.serviceDetection,
        tlsInspection: store.tlsInspection,
        vulnScan: store.vulnScan,
        osDetection: store.osDetection,
        scanNonResponsive: store.scanNonResponsive,
      });
      store.hosts = res.results;
      scene?.setHosts(res.results);
      scene?.setMatrixData(res.results, store.activeDiff, store.matrixView === 'diff');
      if (res.warnings.length > 0) {
        res.warnings.forEach((w) => store.pushLog(w, 'amber'));
      }
      store.pushLog(
        `Survey ${res.cancelled ? 'aborted' : 'complete'}: ${res.onlineHosts} host(s), ${res.totalPorts} port(s) in ${(res.durationMs / 1000).toFixed(1)}s`,
        res.cancelled ? 'amber' : 'mint',
      );
      if (!res.cancelled && res.results.length > 0) {
        store.snapshots = await api.saveScanSnapshot(
          `Survey ${new Date().toLocaleTimeString('en-US', { hour12: false })}`,
          store.targetInput,
          res.results,
        );
      }
    } catch (err) {
      store.pushLog(`Scan error: ${String(err)}`, 'crimson');
    } finally {
      store.scanning = false;
      scene?.setScanning(false);
    }
  }

  async function cancelScan() {
    await api.cancelScan();
    store.pushLog('Abort signal transmitted…', 'amber');
  }

  async function loadDemo() {
    try {
      store.pushLog('Loading 14-node Orbital Showcase Fleet…', 'cyan');
      const payload = await api.loadDemoShowcase();
      store.hosts = payload.hosts;
      store.routeInfo = payload.route;
      store.activeDiff = payload.diff;
      store.snapshots = await api.listScanHistory();
      store.baselineId = payload.baselineSnapshot.id;
      store.targetSnapId = payload.currentSnapshot.id;
      store.trafficTarget = '10.24.0.14';
      store.routeTarget = payload.route.destination;

      scene?.setHosts(payload.hosts);
      scene?.setRoute(payload.route);
      scene?.setMatrixData(payload.hosts, payload.diff, store.matrixView === 'diff');
      store.pushLog(`Showcase ready: ${payload.hosts.length} nodes, ${payload.route.totalHops} hops, diff ready.`, 'mint');
    } catch (err) {
      store.pushLog(`Showcase error: ${String(err)}`, 'crimson');
    }
  }

  async function startTraffic(target?: string, port?: number) {
    if (target) store.trafficTarget = target;
    if (port) store.trafficPort = String(port);
    setMode('telemetry');
    if (store.trafficRunning) return;

    store.trafficTicks = [];
    store.trafficSummary = null;
    store.trafficRunning = true;
    const parsedPort = store.trafficPort.trim() ? Number(store.trafficPort) : null;
    store.pushLog(`Live telemetry test started -> ${store.trafficTarget}${parsedPort ? `:${parsedPort}` : ''}`, 'cyan');

    try {
      await api.startTrafficTest({
        target: store.trafficTarget.trim(),
        port: parsedPort && !Number.isNaN(parsedPort) ? parsedPort : null,
        durationSecs: store.trafficDuration,
        intervalMs: 500,
      });
    } catch (err) {
      store.pushLog(`Telemetry error: ${String(err)}`, 'crimson');
      store.trafficRunning = false;
    }
  }

  async function stopTraffic() {
    await api.stopTrafficTest();
    store.trafficRunning = false;
    store.pushLog('Traffic test stopping…', 'amber');
  }

  async function launchRoute(target?: string) {
    if (target) store.routeTarget = target;
    setMode('route');
    if (store.routeRunning) return;

    store.routeRunning = true;
    store.selectedHop = null;
    store.routeInfo = {
      destination: store.routeTarget.trim(),
      resolvedIp: null,
      hops: [],
      destinationReached: false,
      totalHops: 0,
      failedHops: 0,
      avgRttMs: 0,
      durationMs: 0,
      tracedAt: new Date().toISOString(),
    };
    scene?.setRoute(store.routeInfo);
    store.pushLog(`Tracing route -> ${store.routeTarget}`, 'cyan');

    try {
      const info = await api.traceRoute(store.routeTarget.trim(), store.routeMaxTtl);
      store.routeInfo = info;
      scene?.setRoute(info);
      store.pushLog(`Route complete: ${info.totalHops} hop(s), avg ${info.avgRttMs.toFixed(1)} ms`, 'mint');
    } catch (err) {
      store.pushLog(`Traceroute error: ${String(err)}`, 'crimson');
    } finally {
      store.routeRunning = false;
    }
  }

  async function cancelRoute() {
    await api.cancelTraceRoute();
    store.routeRunning = false;
  }

  async function saveSnapshot() {
    try {
      const label = `Snapshot ${new Date().toLocaleTimeString('en-US', { hour12: false })}`;
      store.snapshots = await api.saveScanSnapshot(label, store.targetInput, store.hosts);
      store.pushLog(`Saved snapshot "${label}"`, 'mint');
    } catch (err) {
      store.pushLog(`Snapshot error: ${String(err)}`, 'crimson');
    }
  }

  async function computeDiff() {
    try {
      const diff = await api.computeScanDiff(store.baselineId, store.targetSnapId);
      store.activeDiff = diff;
      store.matrixView = 'diff';
      scene?.setMatrixData(store.hosts, diff, true);
      store.pushLog(
        `Diff ready: +${diff.summary.totalNewPorts} / -${diff.summary.totalClosedPorts} ports, +${diff.summary.totalNewVulns} CVEs`,
        'mint',
      );
    } catch (err) {
      store.pushLog(`Diff error: ${String(err)}`, 'crimson');
    }
  }

  async function exportReport(format: 'html' | 'json' | 'csv' | 'md') {
    try {
      const path = await api.pickSavePath(format);
      if (!path) return;
      await api.exportReport(format, path, store.hosts);
      store.pushLog(`Exported ${format.toUpperCase()} report -> ${path}`, 'mint');
      store.modalOpen = null;
    } catch (err) {
      store.pushLog(`Export error: ${String(err)}`, 'crimson');
    }
  }

  async function togglePrometheus(enable: boolean, port: number) {
    try {
      store.promStatus = await api.toggleMetricsServer(enable, port);
      store.pushLog(
        enable ? `Prometheus exporter online at ${store.promStatus.url}` : 'Prometheus exporter stopped',
        enable ? 'mint' : 'amber',
      );
    } catch (err) {
      store.pushLog(`Prometheus error: ${String(err)}`, 'crimson');
    }
  }

  function handleWindowKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    if (e.key === '1') setMode('topology');
    else if (e.key === '2') setMode('telemetry');
    else if (e.key === '3') setMode('route');
    else if (e.key === '4') setMode('matrix');
    else if (e.key.toLowerCase() === 'r') scene?.resetCamera();
    else if (e.key.toLowerCase() === 'h') store.hudVisible = !store.hudVisible;
    else if (e.key === 'Escape') {
      if (store.modalOpen) store.modalOpen = null;
      else selectHost(null);
    }
  }

  $effect(() => {
    scene?.setAutoOrbit(store.autoOrbit);
  });
  $effect(() => {
    scene?.setShowLabels(store.showLabels);
  });
  $effect(() => {
    scene?.setBloom(store.bloomEnabled, store.bloomStrength);
  });
  $effect(() => {
    scene?.setStarfieldVisible(store.starfieldVisible);
  });
  $effect(() => {
    scene?.setMatrixData(store.hosts, store.activeDiff, store.matrixView === 'diff');
  });

  onMount(async () => {
    scene = new SurveyorScene(canvasHost, {
      onSelectHost: (ip) => {
        store.selectedHostIp = ip;
        scene?.setSelectedHost(ip);
      },
      onSelectHop: (hop) => {
        store.selectedHop = hop;
        scene?.setSelectedHop(hop);
      },
      onHover: (payload) => {
        store.hover = payload;
      },
      onLabels: (labels) => {
        store.labels = labels;
      },
    });

    window.addEventListener('keydown', handleWindowKey);

    try {
      const ctx = await api.getNetworkContext();
      store.netContext = ctx;
      store.targetInput = ctx.localCidr;
      store.pushLog(`Node online: ${ctx.localIp} (${ctx.platform})`, 'mint');
      store.snapshots = await api.listScanHistory();
      store.promStatus = await api.getMetricsStatus();
    } catch {
      store.pushLog('Ready — click Showcase or enter a target to survey.', 'cyan');
    }

    unlisteners = await Promise.all([
      api.onScanProgress((ev) => {
        store.scanProgress = ev;
      }),
      api.onHostDiscovered((ev) => {
        store.upsertHost(ev.host);
        scene?.setHosts(store.hosts);
        store.pushLog(`Discovered ${ev.host.ip} (${ev.host.ports.length}p)`, 'mint');
      }),
      api.onTrafficTick((tick) => {
        store.trafficTicks = [...store.trafficTicks.slice(-59), tick];
        scene?.setTrafficTicks(store.trafficTicks, true);
      }),
      api.onTrafficComplete((sum) => {
        store.trafficRunning = false;
        store.trafficSummary = sum;
        scene?.setTrafficTicks(store.trafficTicks, false);
        store.pushLog(
          `Traffic test complete: avg ${sum.latency.avg.toFixed(1)} ms, loss ${sum.packetLoss.avg.toFixed(1)}%`,
          sum.cancelled ? 'amber' : 'mint',
        );
      }),
      api.onRouteHop((hop) => {
        if (!store.routeInfo) return;
        const nextHops = [...store.routeInfo.hops, hop];
        store.routeInfo = {
          ...store.routeInfo,
          hops: nextHops,
          totalHops: nextHops.length,
          failedHops: nextHops.filter((h) => h.timedOut).length,
        };
        scene?.setRoute(store.routeInfo);
      }),
    ]);

    // Auto-load the gorgeous 14-node constellation on startup so first impression is unforgettable
    await loadDemo();
  });

  onDestroy(() => {
    window.removeEventListener('keydown', handleWindowKey);
    unlisteners.forEach((u) => u());
    scene?.dispose();
  });
</script>

<div class="viewport">
  <div class="canvas-stage" bind:this={canvasHost}></div>

  <CanvasLabels onSelectHost={(ip) => selectHost(ip)} />

  {#if store.hudVisible}
    <TopCommandBar
      onStartScan={startScan}
      onCancelScan={cancelScan}
      onLoadDemo={loadDemo}
      onOpenModal={(tab) => {
        store.modalTab = tab;
        store.modalOpen = tab === 'export' ? 'export' : 'settings';
      }}
    />

    <LeftTelemetryRail onSelectHost={(ip) => selectHost(ip)} />

    <HostInspector
      onLaunchTraffic={(ip, port) => startTraffic(ip, port)}
      onLaunchRoute={(ip) => launchRoute(ip)}
      onClose={() => selectHost(null)}
    />

    {#if store.mode === 'telemetry'}
      <TrafficControlPanel onStart={() => startTraffic()} onStop={stopTraffic} />
    {:else if store.mode === 'route'}
      <RouteControlPanel
        onTrace={() => launchRoute()}
        onCancel={cancelRoute}
        onSelectHop={(h) => {
          store.selectedHop = h;
          scene?.setSelectedHop(h);
        }}
      />
    {:else if store.mode === 'matrix'}
      <DiffMatrixPanel
        onSaveSnapshot={saveSnapshot}
        onCompare={computeDiff}
        onSelectHost={(ip) => selectHost(ip)}
      />
    {/if}

    <ModeDock
      onModeChange={setMode}
      onResetCamera={() => scene?.resetCamera()}
    />
  {:else}
    <button
      class="zen-restore glass-accent mono"
      onclick={() => (store.hudVisible = true)}
    >
      SHOW HUD [H]
    </button>
  {/if}

  <SettingsExportModal
    onClose={() => (store.modalOpen = null)}
    onExport={exportReport}
    onTogglePrometheus={togglePrometheus}
  />
</div>

<style>
  .viewport {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--bg-void);
  }

  .canvas-stage {
    position: fixed;
    inset: 0;
    z-index: 1;
  }

  .zen-restore {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    padding: 8px 18px;
    border-radius: 999px;
    color: var(--mint);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.14em;
    cursor: pointer;
    z-index: 40;
  }
</style>
