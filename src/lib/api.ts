import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { save } from '@tauri-apps/plugin-dialog';
import { buildPreviewShowcase, previewNetworkContext } from './previewDemo';
import type {
  DemoShowcasePayload,
  HopInfo,
  HostDiscoveredEvent,
  HostScanResult,
  NetworkContextInfo,
  PortPreset,
  PrometheusStatus,
  RouteInfo,
  ScanCompleteEvent,
  ScanConfig,
  ScanDiffResult,
  ScanProgressEvent,
  ScanSnapshot,
  TrafficMetricTick,
  TrafficSummary,
  TrafficTestConfig,
} from './types';

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let previewShowcaseCache: DemoShowcasePayload | null = null;
let previewTrafficTimer: ReturnType<typeof setInterval> | null = null;
let previewTickListeners: Array<(e: TrafficMetricTick) => void> = [];
let previewCompleteListeners: Array<(e: TrafficSummary) => void> = [];

function ensurePreviewShowcase(): DemoShowcasePayload {
  if (!previewShowcaseCache) {
    previewShowcaseCache = buildPreviewShowcase();
  }
  return previewShowcaseCache;
}

export const api = {
  getNetworkContext: () =>
    isTauri
      ? invoke<NetworkContextInfo>('get_network_context')
      : Promise.resolve(previewNetworkContext),

  startScan: (config: ScanConfig) =>
    isTauri
      ? invoke<ScanCompleteEvent>('start_scan', { config })
      : Promise.resolve({
          scanId: 'preview-scan',
          totalHosts: ensurePreviewShowcase().hosts.length,
          onlineHosts: ensurePreviewShowcase().hosts.length,
          totalPorts: ensurePreviewShowcase().hosts.reduce((a, h) => a + h.ports.length, 0),
          totalVulns: ensurePreviewShowcase().hosts.reduce((a, h) => a + h.vulnerabilities.length, 0),
          durationMs: 1200,
          cancelled: false,
          warnings: [],
          results: ensurePreviewShowcase().hosts,
        }),

  cancelScan: () => (isTauri ? invoke<void>('cancel_scan') : Promise.resolve()),

  analyzeEndpoint: (target: string, portPreset?: PortPreset) =>
    invoke<HostScanResult>('analyze_endpoint', { target, portPreset }),

  startTrafficTest: (config: TrafficTestConfig) => {
    if (isTauri) {
      return invoke<TrafficSummary>('start_traffic_test', { config });
    }
    if (previewTrafficTimer) clearInterval(previewTrafficTimer);
    let seq = 0;
    let prevLat = 16;
    let jitter = 1.4;
    const started = Date.now();
    const port = config.port ?? 443;
    const emitTick = () => {
      seq += 1;
      const wave = Math.sin(seq * 0.45) * 9 + Math.cos(seq * 0.22) * 5;
      const lat = Math.max(4, 19 + wave + (Math.random() - 0.5) * 4);
      jitter += (Math.abs(lat - prevLat) - jitter) / 4;
      prevLat = lat;
      const resp = lat * 2.1 + 14 + Math.sin(seq * 0.35) * 12;
      const thr = 115 + Math.cos(seq * 0.28) * 42 + (Math.random() - 0.5) * 16;
      const loss = seq % 9 === 0 ? 10 : seq % 11 === 0 ? 5 : 0;
      const tick: TrafficMetricTick = {
        target: config.target,
        port,
        timestampMs: Date.now(),
        sequence: seq,
        latencyMs: Number(lat.toFixed(2)),
        responseTimeMs: Number(resp.toFixed(2)),
        jitterMs: Number(jitter.toFixed(2)),
        packetLossPct: loss,
        throughputMbps: Number(thr.toFixed(2)),
        success: loss < 10,
        elapsedSecs: Number(((Date.now() - started) / 1000).toFixed(2)),
        durationSecs: config.durationSecs,
      };
      previewTickListeners.forEach((fn) => fn(tick));
    };
    // Seed immediately so waveform looks rich fast
    for (let i = 0; i < 18; i++) emitTick();
    previewTrafficTimer = setInterval(emitTick, 200);
    return new Promise<TrafficSummary>(() => {});
  },

  stopTrafficTest: () => {
    if (isTauri) return invoke<void>('stop_traffic_test');
    if (previewTrafficTimer) {
      clearInterval(previewTrafficTimer);
      previewTrafficTimer = null;
    }
    const summary: TrafficSummary = {
      target: '10.24.0.14',
      port: 443,
      samples: 30,
      succeeded: 29,
      failed: 1,
      durationSecs: 6.0,
      cancelled: true,
      latency: { min: 9.2, avg: 19.1, p95: 31.4, max: 34.2 },
      responseTime: { min: 32.0, avg: 54.3, p95: 76.2, max: 82.0 },
      jitter: { min: 0.6, avg: 2.8, p95: 4.9, max: 5.4 },
      packetLoss: { min: 0, avg: 1.5, p95: 10, max: 10 },
      throughput: { min: 71.2, avg: 118.4, p95: 158.0, max: 162.5 },
    };
    previewCompleteListeners.forEach((fn) => fn(summary));
    return Promise.resolve();
  },

  traceRoute: (destination: string, maxTtl?: number) =>
    isTauri
      ? invoke<RouteInfo>('trace_route', { destination, maxTtl })
      : Promise.resolve(ensurePreviewShowcase().route),

  cancelTraceRoute: () => (isTauri ? invoke<void>('cancel_trace_route') : Promise.resolve()),

  listScanHistory: () =>
    isTauri
      ? invoke<ScanSnapshot[]>('list_scan_history')
      : Promise.resolve([
          ensurePreviewShowcase().currentSnapshot,
          ensurePreviewShowcase().baselineSnapshot,
        ]),

  saveScanSnapshot: (label: string, targets: string, hosts?: HostScanResult[]) =>
    invoke<ScanSnapshot[]>('save_scan_snapshot', { label, targets, hosts }),

  deleteScanSnapshot: (id: string) => invoke<ScanSnapshot[]>('delete_scan_snapshot', { id }),

  computeScanDiff: (baselineId: string, targetId: string) =>
    isTauri
      ? invoke<ScanDiffResult>('compute_scan_diff', { baselineId, targetId })
      : Promise.resolve(ensurePreviewShowcase().diff),

  exportReport: (format: string, outputPath: string, hosts?: HostScanResult[]) =>
    invoke<string>('export_report', { format, outputPath, hosts }),

  toggleMetricsServer: (enable: boolean, port?: number) =>
    invoke<PrometheusStatus>('toggle_metrics_server', { enable, port }),

  getMetricsStatus: () =>
    isTauri
      ? invoke<PrometheusStatus>('get_metrics_status')
      : Promise.resolve({
          running: false,
          port: 2112,
          url: 'http://127.0.0.1:2112/metrics',
        }),

  loadDemoShowcase: () =>
    isTauri
      ? invoke<DemoShowcasePayload>('load_demo_showcase')
      : Promise.resolve(ensurePreviewShowcase()),

  async pickSavePath(format: 'html' | 'json' | 'csv' | 'md'): Promise<string | null> {
    if (!isTauri) return null;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filters: Record<string, { name: string; extensions: string[] }> = {
      html: { name: 'HTML Intelligence Report', extensions: ['html'] },
      json: { name: 'JSON Report', extensions: ['json'] },
      csv: { name: 'CSV Spreadsheet', extensions: ['csv'] },
      md: { name: 'Markdown Report', extensions: ['md'] },
    };
    const path = await save({
      defaultPath: `surveyor-report-${stamp}.${format}`,
      filters: [filters[format]],
    });
    return typeof path === 'string' ? path : null;
  },

  onScanProgress: (cb: (e: ScanProgressEvent) => void): Promise<UnlistenFn> =>
    isTauri
      ? listen<ScanProgressEvent>('surveyor://scan-progress', (ev) => cb(ev.payload))
      : Promise.resolve(() => {}),

  onHostDiscovered: (cb: (e: HostDiscoveredEvent) => void): Promise<UnlistenFn> =>
    isTauri
      ? listen<HostDiscoveredEvent>('surveyor://host-discovered', (ev) => cb(ev.payload))
      : Promise.resolve(() => {}),

  onScanComplete: (cb: (e: ScanCompleteEvent) => void): Promise<UnlistenFn> =>
    isTauri
      ? listen<ScanCompleteEvent>('surveyor://scan-complete', (ev) => cb(ev.payload))
      : Promise.resolve(() => {}),

  onTrafficTick: (cb: (e: TrafficMetricTick) => void): Promise<UnlistenFn> => {
    if (isTauri) {
      return listen<TrafficMetricTick>('surveyor://traffic-tick', (ev) => cb(ev.payload));
    }
    previewTickListeners.push(cb);
    return Promise.resolve(() => {
      previewTickListeners = previewTickListeners.filter((fn) => fn !== cb);
    });
  },

  onTrafficComplete: (cb: (e: TrafficSummary) => void): Promise<UnlistenFn> => {
    if (isTauri) {
      return listen<TrafficSummary>('surveyor://traffic-complete', (ev) => cb(ev.payload));
    }
    previewCompleteListeners.push(cb);
    return Promise.resolve(() => {
      previewCompleteListeners = previewCompleteListeners.filter((fn) => fn !== cb);
    });
  },

  onRouteHop: (cb: (e: HopInfo) => void): Promise<UnlistenFn> =>
    isTauri
      ? listen<HopInfo>('surveyor://route-hop', (ev) => cb(ev.payload))
      : Promise.resolve(() => {}),
};
