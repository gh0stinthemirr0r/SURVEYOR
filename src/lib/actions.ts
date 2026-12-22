/** Everything the interface can do. Components call these; none of them talk to the backend directly. */
import type { UnlistenFn } from '@tauri-apps/api/event';
import { api } from './api';
import { hostName, isSampleSnapshot, ms, plural } from './format';
import { store } from './stores/surveyor.svelte';
import type { PortPreset, ScanSnapshot, View } from './types';

export type ReportFormat = 'html' | 'json' | 'csv' | 'md';

const MAX_TICKS = 1200;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function setView(view: View) {
  store.view = view;
  store.notice = null;
}

/** `reveal` pans the map to the host; leave it off when the click came from the map itself. */
export function selectHost(ip: string | null, reveal = true) {
  store.selectedHostIp = ip;
  store.selectedFinding = null;
  if (ip && reveal) store.revealRequest += 1;
}

export function selectFinding(ip: string, key: string) {
  selectHost(ip);
  store.selectedFinding = key;
}

function buildPreset(): PortPreset {
  if (store.presetKind !== 'custom') return store.presetKind;
  return { custom: { start: store.customStart, end: store.customEnd } };
}

export async function startScan() {
  const targets = store.targetInput.trim();
  if (!targets || store.scanning) return;

  store.notice = null;
  store.scanning = true;
  store.scanCancelling = false;
  store.scanProgress = null;
  store.hosts = [];
  store.scanNote = null;
  store.isSample = false;
  selectHost(null);
  setView('network');
  store.log(`Scanning ${targets}`);

  try {
    const res = await api.startScan({
      targets,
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
    res.warnings.forEach((w) => store.log(w, 'warning'));
    store.scanNote = res.warnings.join(' ') || null;
    const found = `${plural(res.onlineHosts, 'host')} and ${plural(res.totalPorts, 'open port')}`;
    const took = `${(res.durationMs / 1000).toFixed(1)} s`;
    if (res.cancelled) store.log(`Scan cancelled after ${took}. Found ${found}.`, 'warning');
    else store.log(`Scan finished in ${took}. Found ${found}.`, 'success');

    if (!res.cancelled && res.results.length > 0) {
      store.snapshots = await api.saveScanSnapshot(targets, targets, res.results);
      pickDefaultComparison();
    }
  } catch (err) {
    store.fail(`The scan could not run. ${message(err)}`);
  } finally {
    store.scanning = false;
    store.scanCancelling = false;
    store.scanProgress = null;
  }
}

export async function cancelScan() {
  store.scanCancelling = true;
  await api.cancelScan();
}

export async function loadSample() {
  store.notice = null;
  try {
    const sample = await api.loadDemoShowcase();
    store.hosts = sample.hosts;
    store.scanNote = null;
    store.isSample = true;
    store.routeInfo = sample.route;
    store.selectedHop = null;
    store.snapshots = await api.listScanHistory();
    store.baselineId = sample.baselineSnapshot.id;
    store.targetSnapId = sample.currentSnapshot.id;
    store.activeDiff = sample.diff;
    selectHost(null);
    store.log(`Loaded the sample network: ${plural(sample.hosts.length, 'host')}`);
  } catch (err) {
    store.fail(`The sample network could not be loaded. ${message(err)}`);
  }
}

export function clearHosts() {
  if (store.isSample) {
    store.routeInfo = null;
    store.activeDiff = null;
    store.baselineId = '';
    store.targetSnapId = '';
    pickDefaultComparison();
  }
  store.hosts = [];
  store.scanNote = null;
  store.isSample = false;
  selectHost(null);
}

// Snapshots

export function openSnapshot(snap: ScanSnapshot) {
  store.hosts = snap.hosts;
  store.isSample = isSampleSnapshot(snap);
  store.dialog = null;
  selectHost(null);
  setView('network');
  store.log(`Opened snapshot "${snap.label}"`);
}

export async function saveSnapshot() {
  const label = store.targetInput.trim() || 'Snapshot';
  try {
    store.snapshots = await api.saveScanSnapshot(label, store.targetInput, store.hosts);
    store.log(`Saved snapshot "${label}"`, 'success');
    pickDefaultComparison();
  } catch (err) {
    store.fail(`The snapshot could not be saved. ${message(err)}`);
  }
}

export async function deleteSnapshot(snap: ScanSnapshot) {
  try {
    store.snapshots = await api.deleteScanSnapshot(snap.id);
    if (store.baselineId === snap.id) store.baselineId = '';
    if (store.targetSnapId === snap.id) store.targetSnapId = '';
    store.log(`Deleted snapshot "${snap.label}"`);
    await compareSnapshots();
  } catch (err) {
    store.fail(`The snapshot could not be deleted. ${message(err)}`);
  }
}

/** Newest snapshot against the one before it for the same targets. */
function pickDefaultComparison() {
  const [latest, ...rest] = store.snapshots.filter((s) => !isSampleSnapshot(s));
  if (!latest) return;
  store.targetSnapId = latest.id;
  store.baselineId = rest.find((s) => s.targets === latest.targets)?.id ?? '';
  void compareSnapshots();
}

let compareSeq = 0;

export async function compareSnapshots() {
  const { baselineId, targetSnapId } = store;
  const seq = ++compareSeq;
  if (!baselineId || !targetSnapId || baselineId === targetSnapId) {
    store.activeDiff = null;
    return;
  }
  try {
    const diff = await api.computeScanDiff(baselineId, targetSnapId);
    if (seq === compareSeq) store.activeDiff = diff;
  } catch (err) {
    if (seq === compareSeq) store.activeDiff = null;
    store.fail(`These snapshots could not be compared. ${message(err)}`);
  }
}

// Connection test

export async function startTraffic() {
  const target = store.trafficTarget.trim();
  if (!target || store.trafficRunning) return;
  const port = store.trafficPort.trim() ? Number(store.trafficPort) : null;
  if (port !== null && !(Number.isInteger(port) && port >= 1 && port <= 65535)) {
    store.notice = 'Port must be a whole number from 1 to 65535. Leave it empty to choose one automatically.';
    return;
  }

  store.notice = null;
  store.trafficTicks = [];
  store.trafficSummary = null;
  store.trafficStopping = false;
  store.trafficRunning = true;
  store.log(`Testing connection to ${target}${port ? `, port ${port}` : ''}`);
  try {
    await api.startTrafficTest({ target, port, durationSecs: store.trafficDuration, intervalMs: 500 });
  } catch (err) {
    store.trafficRunning = false;
    store.fail(`The connection test could not run. ${message(err)}`);
  }
}

export async function stopTraffic() {
  store.trafficStopping = true;
  await api.stopTrafficTest();
}

export function testHost(ip: string, port?: number) {
  setView('performance');
  if (store.trafficRunning) {
    store.notice = `A test of ${store.trafficTarget} is still running. Stop it before testing ${ip}.`;
    return;
  }
  store.trafficTarget = ip;
  store.trafficPort = port ? String(port) : '';
  void startTraffic();
}

// Route

export async function startTrace() {
  const destination = store.routeTarget.trim();
  if (!destination || store.routeRunning) return;

  store.notice = null;
  store.routeRunning = true;
  store.routeCancelling = false;
  store.selectedHop = null;
  store.routeInfo = {
    destination,
    resolvedIp: null,
    hops: [],
    destinationReached: false,
    totalHops: 0,
    failedHops: 0,
    avgRttMs: 0,
    durationMs: 0,
    tracedAt: new Date().toISOString(),
  };
  store.log(`Tracing route to ${destination}`);
  try {
    const info = await api.traceRoute(destination, store.routeMaxTtl);
    store.routeInfo = info;
    if (store.routeCancelling) store.log(`Trace cancelled after ${plural(info.totalHops, 'hop')}`, 'warning');
    else store.log(`Trace finished: ${plural(info.totalHops, 'hop')}, ${ms(info.avgRttMs)} on average`, 'success');
  } catch (err) {
    store.routeInfo = null;
    store.fail(`The route could not be traced. ${message(err)}`);
  } finally {
    store.routeRunning = false;
    store.routeCancelling = false;
  }
}

export async function cancelTrace() {
  store.routeCancelling = true;
  await api.cancelTraceRoute();
}

export function traceHost(ip: string) {
  setView('route');
  if (store.routeRunning) {
    store.notice = `A trace to ${store.routeTarget} is still running. Cancel it before tracing ${ip}.`;
    return;
  }
  store.routeTarget = ip;
  void startTrace();
}

// Reports and metrics

export async function exportReport(format: ReportFormat) {
  try {
    const path = await api.pickSavePath(format);
    if (!path) return;
    await api.exportReport(format, path, store.hosts);
    store.log(`Saved report to ${path}`, 'success');
  } catch (err) {
    store.fail(`The report could not be saved. ${message(err)}`);
  }
}

export async function toggleExporter(enable: boolean, port: number) {
  store.promStatus = await api.toggleMetricsServer(enable, port);
  store.log(enable ? `Metrics exporter listening on ${store.promStatus.url}` : 'Metrics exporter stopped');
}

// Startup

export async function init(): Promise<UnlistenFn> {
  const unlisten = await Promise.all([
    api.onScanProgress((ev) => {
      store.scanProgress = ev;
    }),
    api.onHostDiscovered(({ host }) => {
      store.upsertHost(host);
      store.log(`Found ${hostName(host)} (${host.ip}) with ${plural(host.ports.length, 'open port')}`);
    }),
    api.onTrafficTick((tick) => {
      if (!store.trafficRunning) return;
      store.trafficTicks = [...store.trafficTicks.slice(1 - MAX_TICKS), tick];
    }),
    api.onTrafficComplete((sum) => {
      store.trafficRunning = false;
      store.trafficStopping = false;
      store.trafficSummary = sum;
      store.log(
        `Connection test ${sum.cancelled ? 'stopped' : 'finished'}: ${
          sum.succeeded
            ? `${ms(sum.latency.avg)} average latency, ${sum.failed} of ${plural(sum.samples, 'probe')} failed`
            : `no reply to ${plural(sum.samples, 'probe')}`
        }`,
        sum.failed ? 'warning' : 'success',
      );
    }),
    api.onRouteHop((hop) => {
      const cur = store.routeInfo;
      if (!cur || !store.routeRunning) return;
      const hops = [...cur.hops, hop];
      const answered = hops.flatMap((h) => (h.avgRttMs === null ? [] : [h.avgRttMs]));
      store.routeInfo = {
        ...cur,
        hops,
        totalHops: hops.length,
        failedHops: hops.filter((h) => h.timedOut).length,
        avgRttMs: answered.length ? answered.reduce((a, b) => a + b, 0) / answered.length : 0,
      };
    }),
  ]);

  try {
    const ctx = await api.getNetworkContext();
    store.netContext = ctx;
    if (!store.targetInput) store.targetInput = ctx.localCidr;
    store.snapshots = await api.listScanHistory();
    store.promStatus = await api.getMetricsStatus();
    pickDefaultComparison();
  } catch (err) {
    store.log(`Could not read the local network settings. ${message(err)}`, 'warning');
  }

  return () => unlisten.forEach((u) => u());
}
