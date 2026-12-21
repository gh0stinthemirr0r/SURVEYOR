import type {
  HostScanResult,
  HoverPayload,
  LogEntry,
  NetworkContextInfo,
  PortPresetKind,
  ProjectedLabel,
  PrometheusStatus,
  RouteInfo,
  ScanDiffResult,
  ScanProgressEvent,
  ScanSnapshot,
  TrafficMetricTick,
  TrafficSummary,
  ViewMode,
} from '../types';

let logSeq = 1;

function nowTime(): string {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

class SurveyorStore {
  mode = $state<ViewMode>('topology');
  hudVisible = $state(true);
  leftRailOpen = $state(true);
  modalOpen = $state<'settings' | 'export' | null>(null);
  modalTab = $state<'scan' | 'prometheus' | 'visual' | 'export'>('scan');

  // Network & Scan state
  netContext = $state<NetworkContextInfo | null>(null);
  targetInput = $state('127.0.0.1');
  presetKind = $state<PortPresetKind>('quick');
  customStart = $state(1);
  customEnd = $state(1024);
  timeoutMs = $state(650);
  concurrency = $state(128);
  scanUdp = $state(false);
  serviceDetection = $state(true);
  tlsInspection = $state(true);
  vulnScan = $state(true);
  osDetection = $state(true);
  scanNonResponsive = $state(false);

  scanning = $state(false);
  scanProgress = $state<ScanProgressEvent | null>(null);
  hosts = $state<HostScanResult[]>([]);
  selectedHostIp = $state<string | null>(null);
  hostFilter = $state('');

  // Telemetry state
  trafficTarget = $state('1.1.1.1');
  trafficPort = $state<string>('');
  trafficDuration = $state(30);
  trafficRunning = $state(false);
  trafficTicks = $state<TrafficMetricTick[]>([]);
  trafficSummary = $state<TrafficSummary | null>(null);

  // Route state
  routeTarget = $state('1.1.1.1');
  routeMaxTtl = $state(20);
  routeRunning = $state(false);
  routeInfo = $state<RouteInfo | null>(null);
  selectedHop = $state<number | null>(null);

  // History / Diff Matrix state
  snapshots = $state<ScanSnapshot[]>([]);
  baselineId = $state<string>('');
  targetSnapId = $state<string>('');
  activeDiff = $state<ScanDiffResult | null>(null);
  matrixView = $state<'threat' | 'diff'>('threat');

  // 3D visual controls
  autoOrbit = $state(true);
  showLabels = $state(true);
  bloomEnabled = $state(true);
  bloomStrength = $state(0.62);
  starfieldVisible = $state(true);

  // Prometheus
  promStatus = $state<PrometheusStatus>({
    running: false,
    port: 2112,
    url: 'http://127.0.0.1:2112/metrics',
  });

  // Live 3D overlays
  labels = $state<ProjectedLabel[]>([]);
  hover = $state<HoverPayload | null>(null);

  // Event log stream
  logs = $state<LogEntry[]>([]);

  selectedHost = $derived(this.hosts.find((h) => h.ip === this.selectedHostIp) ?? null);

  filteredHosts = $derived.by(() => {
    const q = this.hostFilter.trim().toLowerCase();
    const list = q
      ? this.hosts.filter(
          (h) =>
            h.ip.toLowerCase().includes(q) ||
            (h.hostname?.toLowerCase().includes(q) ?? false) ||
            h.osGuess.toLowerCase().includes(q) ||
            h.deviceType.toLowerCase().includes(q),
        )
      : this.hosts;
    return [...list].sort((a, b) => b.riskScore - a.riskScore || a.ip.localeCompare(b.ip));
  });

  stats = $derived.by(() => {
    const online = this.hosts.filter((h) => h.online).length;
    const ports = this.hosts.reduce((acc, h) => acc + h.ports.length, 0);
    const vulns = this.hosts.reduce((acc, h) => acc + h.vulnerabilities.length, 0);
    const avgLatency =
      online > 0
        ? this.hosts.filter((h) => h.online).reduce((acc, h) => acc + h.latencyMs, 0) / online
        : 0;
    const avgRisk =
      this.hosts.length > 0
        ? this.hosts.reduce((acc, h) => acc + h.riskScore, 0) / this.hosts.length
        : 0;
    return { online, total: this.hosts.length, ports, vulns, avgLatency, avgRisk };
  });

  pushLog(text: string, level: LogEntry['level'] = 'info') {
    this.logs = [
      { id: logSeq++, time: nowTime(), level, text },
      ...this.logs.slice(0, 49),
    ];
  }

  upsertHost(host: HostScanResult) {
    const idx = this.hosts.findIndex((h) => h.ip === host.ip);
    if (idx >= 0) {
      const next = [...this.hosts];
      next[idx] = host;
      this.hosts = next;
    } else {
      this.hosts = [...this.hosts, host];
    }
  }
}

export const store = new SurveyorStore();
