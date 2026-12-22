/**
 * Stand-in backend for running the interface in a plain browser (`pnpm dev`).
 * It replays the sample network with realistic timing so every state can be exercised.
 */
import type { SurveyorApi } from './api';
import { buildPreviewShowcase, previewNetworkContext } from './previewDemo';
import type {
  HopInfo,
  HostDiscoveredEvent,
  MetricStats,
  PrometheusStatus,
  ScanProgressEvent,
  ScanSnapshot,
  TrafficMetricTick,
  TrafficSummary,
} from './types';

const wait = (t: number) => new Promise((r) => setTimeout(r, t));

function channel<T>() {
  const subs = new Set<(e: T) => void>();
  return {
    emit: (e: T) => subs.forEach((fn) => fn(e)),
    on: (cb: (e: T) => void) => {
      subs.add(cb);
      return Promise.resolve(() => void subs.delete(cb));
    },
  };
}

function stats(vals: number[]): MetricStats {
  if (!vals.length) return { min: 0, avg: 0, p95: 0, max: 0 };
  const s = [...vals].sort((a, b) => a - b);
  return {
    min: s[0],
    avg: s.reduce((a, b) => a + b, 0) / s.length,
    p95: s[Math.ceil(s.length * 0.95) - 1],
    max: s[s.length - 1],
  };
}

export function createPreviewApi(): SurveyorApi {
  const sample = buildPreviewShowcase();
  const progress = channel<ScanProgressEvent>();
  const discovered = channel<HostDiscoveredEvent>();
  const tick = channel<TrafficMetricTick>();
  const complete = channel<TrafficSummary>();
  const hop = channel<HopInfo>();

  let snapshots: ScanSnapshot[] = [];
  let prom: PrometheusStatus = { running: false, port: 2112, url: 'http://127.0.0.1:2112/metrics' };
  let scanCancelled = false;
  let trafficCancelled = false;
  let routeCancelled = false;
  let seq = 1;

  return {
    getNetworkContext: async () => previewNetworkContext,

    async startScan() {
      scanCancelled = false;
      const started = Date.now();
      const found = [];
      const total = 254;
      for (let i = 1; i <= total && !scanCancelled; i += 1) {
        const ip = `10.24.0.${i}`;
        const host = sample.hosts.find((h) => h.ip === ip);
        progress.emit({
          scanId: 'preview',
          stage: 'probing',
          currentHost: ip,
          completedHosts: i - 1,
          totalHosts: total,
          discoveredHosts: found.length,
          discoveredPorts: found.reduce((n, h) => n + h.ports.length, 0),
          progressPct: (i / total) * 95,
          message: `Scanning ${total} addresses, ${found.length} ${found.length === 1 ? 'host' : 'hosts'} found`,
        });
        await wait(host ? 180 : 12);
        if (host) {
          found.push(host);
          discovered.emit({ scanId: 'preview', host });
        }
      }
      return {
        scanId: 'preview',
        totalHosts: total,
        onlineHosts: found.length,
        totalPorts: found.reduce((n, h) => n + h.ports.length, 0),
        totalVulns: found.reduce((n, h) => n + h.vulnerabilities.length, 0),
        durationMs: Date.now() - started,
        cancelled: scanCancelled,
        warnings: [],
        results: found,
      };
    },
    cancelScan: async () => void (scanCancelled = true),

    async startTrafficTest(config) {
      trafficCancelled = false;
      const started = Date.now();
      const port = config.port ?? 443;
      const ticks: TrafficMetricTick[] = [];
      let prev = 16;
      let jitter = 1.4;
      const elapsed = () => (Date.now() - started) / 1000;
      while (!trafficCancelled && (config.durationSecs === 0 || elapsed() < config.durationSecs)) {
        const n = ticks.length + 1;
        const ok = n % 17 !== 0;
        const spike = n % 23 === 0 ? 26 : 0;
        const latency = ok ? 18 + Math.sin(n * 0.35) * 4 + Math.random() * 5 + spike : 0;
        if (ok) {
          jitter += (Math.abs(latency - prev) - jitter) / 16;
          prev = latency;
        }
        const recent = [...ticks.slice(-19).map((t) => t.success), ok];
        const t: TrafficMetricTick = {
          target: config.target,
          port,
          timestampMs: Date.now(),
          sequence: n,
          latencyMs: latency,
          responseTimeMs: ok ? latency * 2.1 + 14 + Math.random() * 6 : 0,
          jitterMs: jitter,
          packetLossPct: (recent.filter((r) => !r).length / recent.length) * 100,
          throughputMbps: ok ? 115 + Math.cos(n * 0.28) * 22 + Math.random() * 16 : 0,
          success: ok,
          elapsedSecs: elapsed(),
          durationSecs: config.durationSecs,
        };
        ticks.push(t);
        tick.emit(t);
        await wait(config.intervalMs);
      }
      const good = ticks.filter((t) => t.success);
      const summary: TrafficSummary = {
        target: config.target,
        port,
        samples: ticks.length,
        succeeded: good.length,
        failed: ticks.length - good.length,
        durationSecs: elapsed(),
        cancelled: trafficCancelled,
        latency: stats(good.map((t) => t.latencyMs)),
        responseTime: stats(good.map((t) => t.responseTimeMs)),
        jitter: stats(good.map((t) => t.jitterMs)),
        packetLoss: stats(ticks.map((t) => t.packetLossPct)),
        throughput: stats(good.map((t) => t.throughputMbps)),
      };
      complete.emit(summary);
      return summary;
    },
    stopTrafficTest: async () => void (trafficCancelled = true),

    async traceRoute(destination) {
      routeCancelled = false;
      const hops: HopInfo[] = [];
      for (const h of sample.route.hops) {
        await wait(h.timedOut ? 900 : 320);
        if (routeCancelled) break;
        hops.push(h);
        hop.emit(h);
      }
      return {
        ...sample.route,
        destination,
        hops,
        totalHops: hops.length,
        failedHops: hops.filter((h) => h.timedOut).length,
        destinationReached: hops.some((h) => h.isDestination),
      };
    },
    cancelTraceRoute: async () => void (routeCancelled = true),

    listScanHistory: async () => snapshots,
    async saveScanSnapshot(label, targets, hosts = []) {
      const snap: ScanSnapshot = {
        id: `preview-${seq++}`,
        label,
        targets,
        createdAt: new Date().toISOString(),
        hostCount: hosts.length,
        portCount: hosts.reduce((n, h) => n + h.ports.length, 0),
        vulnCount: hosts.reduce((n, h) => n + h.vulnerabilities.length, 0),
        avgRisk: hosts.reduce((n, h) => n + h.riskScore, 0) / Math.max(1, hosts.length),
        hosts,
      };
      snapshots = [snap, ...snapshots];
      return snapshots;
    },
    async deleteScanSnapshot(id) {
      snapshots = snapshots.filter((s) => s.id !== id);
      return snapshots;
    },
    async computeScanDiff(baselineId, targetId) {
      const isSamplePair = baselineId.startsWith('demo-') && targetId.startsWith('demo-');
      if (isSamplePair) return sample.diff;
      const zero = Object.fromEntries(Object.keys(sample.diff.summary).map((k) => [k, 0]));
      return { ...sample.diff, baselineId, targetId, hostDiffs: [], summary: zero as unknown as typeof sample.diff.summary };
    },

    pickSavePath: async () => {
      throw new Error('Saving reports needs the desktop app.');
    },
    exportReport: async (_format, path) => path,

    async toggleMetricsServer(running, port = 2112) {
      prom = { running, port, url: `http://127.0.0.1:${port}/metrics` };
      return prom;
    },
    getMetricsStatus: async () => prom,

    async loadDemoShowcase() {
      snapshots = [
        sample.currentSnapshot,
        sample.baselineSnapshot,
        ...snapshots.filter((s) => !s.id.startsWith('demo-')),
      ];
      return sample;
    },

    onScanProgress: progress.on,
    onHostDiscovered: discovered.on,
    onTrafficTick: tick.on,
    onTrafficComplete: complete.on,
    onRouteHop: hop.on,
  };
}
