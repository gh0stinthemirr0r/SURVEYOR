import { hostName, severityRank } from '../format';
import type {
  HostScanResult,
  LogEntry,
  LogLevel,
  NetworkContextInfo,
  PortPresetKind,
  PrometheusStatus,
  RouteInfo,
  ScanDiffResult,
  ScanProgressEvent,
  ScanSnapshot,
  ThemePreference,
  TrafficMetricTick,
  TrafficSummary,
  View,
  VulnerabilityMatch,
} from '../types';

let logSeq = 1;

export interface FindingRow {
  key: string;
  host: HostScanResult;
  finding: VulnerabilityMatch;
}

export const findingKey = (ip: string, v: VulnerabilityMatch): string => `${ip}|${v.id}|${v.port ?? ''}`;

class SurveyorStore {
  view = $state<View>('network');
  dialog = $state<'settings' | 'snapshots' | null>(null);

  // Appearance
  theme = $state<ThemePreference>('system');
  resolvedTheme = $state<'light' | 'dark'>('light');
  showLabels = $state(true);
  mapExpanded = $state(false);

  // Scan
  netContext = $state<NetworkContextInfo | null>(null);
  targetInput = $state('');
  presetKind = $state<PortPresetKind>('quick');
  customStart = $state(1);
  customEnd = $state(1024);
  timeoutMs = $state(650);
  concurrency = $state(512);
  scanUdp = $state(false);
  serviceDetection = $state(true);
  tlsInspection = $state(true);
  vulnScan = $state(true);
  osDetection = $state(true);
  scanNonResponsive = $state(false);

  scanning = $state(false);
  scanCancelling = $state(false);
  scanProgress = $state<ScanProgressEvent | null>(null);
  hosts = $state.raw<HostScanResult[]>([]);
  isSample = $state(false);
  selectedHostIp = $state<string | null>(null);
  selectedFinding = $state<string | null>(null);
  /** Bumped when a selection made outside the map should bring the host into view. */
  revealRequest = $state(0);

  // Connection test
  trafficTarget = $state('1.1.1.1');
  trafficPort = $state('');
  trafficDuration = $state(30);
  trafficRunning = $state(false);
  trafficStopping = $state(false);
  trafficTicks = $state.raw<TrafficMetricTick[]>([]);
  trafficSummary = $state.raw<TrafficSummary | null>(null);

  // Route
  routeTarget = $state('1.1.1.1');
  routeMaxTtl = $state(20);
  routeRunning = $state(false);
  routeCancelling = $state(false);
  routeInfo = $state.raw<RouteInfo | null>(null);
  selectedHop = $state<number | null>(null);

  // Snapshots
  snapshots = $state.raw<ScanSnapshot[]>([]);
  baselineId = $state('');
  targetSnapId = $state('');
  activeDiff = $state.raw<ScanDiffResult | null>(null);

  // Metrics exporter
  promStatus = $state<PrometheusStatus>({
    running: false,
    port: 2112,
    url: 'http://127.0.0.1:2112/metrics',
  });

  logs = $state.raw<LogEntry[]>([]);
  /** Error shown under the toolbar until dismissed. */
  notice = $state<string | null>(null);
  /** Something worth knowing about the current scan results, shown above the map. */
  scanNote = $state<string | null>(null);

  selectedHost = $derived(this.hosts.find((h) => h.ip === this.selectedHostIp) ?? null);

  findings = $derived.by<FindingRow[]>(() =>
    this.hosts
      .flatMap((host) =>
        host.vulnerabilities.map((finding) => ({ key: findingKey(host.ip, finding), host, finding })),
      )
      .sort(
        (a, b) =>
          severityRank(a.finding.severity) - severityRank(b.finding.severity) ||
          b.finding.cvss - a.finding.cvss ||
          hostName(a.host).localeCompare(hostName(b.host)),
      ),
  );

  stats = $derived.by(() => {
    const online = this.hosts.filter((h) => h.online);
    return {
      total: this.hosts.length,
      online: online.length,
      ports: this.hosts.reduce((n, h) => n + h.ports.length, 0),
      findings: this.findings.length,
      avgLatency: online.length ? online.reduce((n, h) => n + h.latencyMs, 0) / online.length : 0,
    };
  });

  log(text: string, level: LogLevel = 'info') {
    const time = new Date().toLocaleTimeString('en-GB');
    this.logs = [{ id: logSeq++, time, level, text }, ...this.logs.slice(0, 199)];
  }

  fail(text: string) {
    this.log(text, 'error');
    this.notice = text;
  }

  upsertHost(host: HostScanResult) {
    const known = this.hosts.some((h) => h.ip === host.ip);
    this.hosts = known ? this.hosts.map((h) => (h.ip === host.ip ? host : h)) : [...this.hosts, host];
  }
}

export const store = new SurveyorStore();
