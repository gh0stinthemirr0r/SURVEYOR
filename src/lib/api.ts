import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { save } from '@tauri-apps/plugin-dialog';
import { createPreviewApi } from './previewApi';
import type {
  DemoShowcasePayload,
  HopInfo,
  HostDiscoveredEvent,
  HostScanResult,
  NetworkContextInfo,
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

type Listener<T> = (cb: (e: T) => void) => Promise<UnlistenFn>;

export interface SurveyorApi {
  getNetworkContext(): Promise<NetworkContextInfo>;
  startScan(config: ScanConfig): Promise<ScanCompleteEvent>;
  cancelScan(): Promise<void>;
  startTrafficTest(config: TrafficTestConfig): Promise<TrafficSummary>;
  stopTrafficTest(): Promise<void>;
  traceRoute(destination: string, maxTtl?: number): Promise<RouteInfo>;
  cancelTraceRoute(): Promise<void>;
  listScanHistory(): Promise<ScanSnapshot[]>;
  saveScanSnapshot(label: string, targets: string, hosts?: HostScanResult[]): Promise<ScanSnapshot[]>;
  deleteScanSnapshot(id: string): Promise<ScanSnapshot[]>;
  computeScanDiff(baselineId: string, targetId: string): Promise<ScanDiffResult>;
  pickSavePath(format: 'html' | 'json' | 'csv' | 'md'): Promise<string | null>;
  exportReport(format: string, outputPath: string, hosts?: HostScanResult[]): Promise<string>;
  toggleMetricsServer(enable: boolean, port?: number): Promise<PrometheusStatus>;
  getMetricsStatus(): Promise<PrometheusStatus>;
  loadDemoShowcase(): Promise<DemoShowcasePayload>;
  onScanProgress: Listener<ScanProgressEvent>;
  onHostDiscovered: Listener<HostDiscoveredEvent>;
  onTrafficTick: Listener<TrafficMetricTick>;
  onTrafficComplete: Listener<TrafficSummary>;
  onRouteHop: Listener<HopInfo>;
}

const on =
  <T>(event: string): Listener<T> =>
  (cb) =>
    listen<T>(event, (ev) => cb(ev.payload));

const FORMAT_NAMES = { html: 'HTML report', json: 'JSON', csv: 'CSV', md: 'Markdown' };

const tauriApi: SurveyorApi = {
  getNetworkContext: () => invoke('get_network_context'),
  startScan: (config) => invoke('start_scan', { config }),
  cancelScan: () => invoke('cancel_scan'),
  startTrafficTest: (config) => invoke('start_traffic_test', { config }),
  stopTrafficTest: () => invoke('stop_traffic_test'),
  traceRoute: (destination, maxTtl) => invoke('trace_route', { destination, maxTtl }),
  cancelTraceRoute: () => invoke('cancel_trace_route'),
  listScanHistory: () => invoke('list_scan_history'),
  saveScanSnapshot: (label, targets, hosts) => invoke('save_scan_snapshot', { label, targets, hosts }),
  deleteScanSnapshot: (id) => invoke('delete_scan_snapshot', { id }),
  computeScanDiff: (baselineId, targetId) => invoke('compute_scan_diff', { baselineId, targetId }),
  async pickSavePath(format) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return save({
      defaultPath: `surveyor-report-${stamp}.${format}`,
      filters: [{ name: FORMAT_NAMES[format], extensions: [format] }],
    });
  },
  exportReport: (format, outputPath, hosts) => invoke('export_report', { format, outputPath, hosts }),
  toggleMetricsServer: (enable, port) => invoke('toggle_metrics_server', { enable, port }),
  getMetricsStatus: () => invoke('get_metrics_status'),
  loadDemoShowcase: () => invoke('load_demo_showcase'),
  onScanProgress: on('surveyor://scan-progress'),
  onHostDiscovered: on('surveyor://host-discovered'),
  onTrafficTick: on('surveyor://traffic-tick'),
  onTrafficComplete: on('surveyor://traffic-complete'),
  onRouteHop: on('surveyor://route-hop'),
};

const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const api: SurveyorApi = isTauri ? tauriApi : createPreviewApi();
