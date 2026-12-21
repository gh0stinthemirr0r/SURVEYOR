export type ViewMode = 'topology' | 'telemetry' | 'route' | 'matrix';

export type PortPresetKind = 'quick' | 'top100' | 'top1000' | 'custom';

export type PortPreset =
  | 'quick'
  | 'top100'
  | 'top1000'
  | { custom: { start: number; end: number } };

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export interface ScanConfig {
  targets: string;
  portPreset: PortPreset;
  timeoutMs: number;
  concurrency: number;
  scanUdp: boolean;
  serviceDetection: boolean;
  tlsInspection: boolean;
  vulnScan: boolean;
  osDetection: boolean;
  scanNonResponsive: boolean;
}

export interface TlsInfo {
  protocolVersion: string;
  cipherSuite: string;
  subjectCn: string;
  issuerCn: string;
  notBefore: string;
  notAfter: string;
  daysUntilExpiry: number;
  selfSigned: boolean;
  expired: boolean;
  grade: string;
}

export interface PortInfo {
  port: number;
  protocol: string;
  state: string;
  service: string;
  product: string;
  version: string;
  banner: string;
  responseTimeMs: number;
  tls: TlsInfo | null;
  headers: Record<string, string>;
  category: string;
}

export interface VulnerabilityMatch {
  id: string;
  title: string;
  severity: Severity;
  cvss: number;
  port: number | null;
  service: string;
  description: string;
  remediation: string;
  exploitAvailable: boolean;
}

export interface HostScanResult {
  ip: string;
  hostname: string | null;
  online: boolean;
  deviceType: string;
  osGuess: string;
  mac: string | null;
  vendor: string | null;
  ttl: number | null;
  latencyMs: number;
  packetLossPct: number;
  ports: PortInfo[];
  vulnerabilities: VulnerabilityMatch[];
  riskScore: number;
  scannedAt: string;
}

export interface ScanProgressEvent {
  scanId: string;
  stage: string;
  currentHost: string;
  completedHosts: number;
  totalHosts: number;
  discoveredHosts: number;
  discoveredPorts: number;
  progressPct: number;
  message: string;
}

export interface HostDiscoveredEvent {
  scanId: string;
  host: HostScanResult;
}

export interface ScanCompleteEvent {
  scanId: string;
  totalHosts: number;
  onlineHosts: number;
  totalPorts: number;
  totalVulns: number;
  durationMs: number;
  cancelled: boolean;
  warnings: string[];
  results: HostScanResult[];
}

export interface TrafficTestConfig {
  target: string;
  port: number | null;
  durationSecs: number;
  intervalMs: number;
}

export interface TrafficMetricTick {
  target: string;
  port: number;
  timestampMs: number;
  sequence: number;
  latencyMs: number;
  responseTimeMs: number;
  jitterMs: number;
  packetLossPct: number;
  throughputMbps: number;
  success: boolean;
  elapsedSecs: number;
  durationSecs: number;
}

export interface MetricStats {
  min: number;
  avg: number;
  p95: number;
  max: number;
}

export interface TrafficSummary {
  target: string;
  port: number;
  samples: number;
  succeeded: number;
  failed: number;
  durationSecs: number;
  cancelled: boolean;
  latency: MetricStats;
  responseTime: MetricStats;
  jitter: MetricStats;
  packetLoss: MetricStats;
  throughput: MetricStats;
}

export interface HopInfo {
  hopNumber: number;
  ip: string | null;
  hostname: string | null;
  rttsMs: (number | null)[];
  avgRttMs: number | null;
  packetLossPct: number;
  timedOut: boolean;
  isDestination: boolean;
  asnHint: string | null;
}

export interface RouteInfo {
  destination: string;
  resolvedIp: string | null;
  hops: HopInfo[];
  destinationReached: boolean;
  totalHops: number;
  failedHops: number;
  avgRttMs: number;
  durationMs: number;
  tracedAt: string;
}

export interface ScanSnapshot {
  id: string;
  label: string;
  targets: string;
  createdAt: string;
  hostCount: number;
  portCount: number;
  vulnCount: number;
  avgRisk: number;
  hosts: HostScanResult[];
}

export interface HostDiff {
  ip: string;
  hostname: string | null;
  status: 'added' | 'removed' | 'changed';
  osChanged: boolean;
  previousOs: string | null;
  currentOs: string | null;
  newPorts: number[];
  closedPorts: number[];
  newServices: string[];
  removedServices: string[];
  newVulns: string[];
  resolvedVulns: string[];
  riskDelta: number;
}

export interface DiffSummary {
  totalHostsChanged: number;
  totalNewHosts: number;
  totalMissingHosts: number;
  totalNewPorts: number;
  totalClosedPorts: number;
  totalNewServices: number;
  totalRemovedServices: number;
  totalNewVulns: number;
  totalResolvedVulns: number;
  riskDelta: number;
}

export interface ScanDiffResult {
  baselineId: string;
  baselineLabel: string;
  baselineTime: string;
  targetId: string;
  targetLabel: string;
  targetTime: string;
  hostDiffs: HostDiff[];
  summary: DiffSummary;
}

export interface NetworkContextInfo {
  localIp: string;
  localCidr: string;
  gatewayGuess: string;
  hostname: string;
  platform: string;
}

export interface PrometheusStatus {
  running: boolean;
  port: number;
  url: string;
}

export interface DemoShowcasePayload {
  hosts: HostScanResult[];
  route: RouteInfo;
  baselineSnapshot: ScanSnapshot;
  currentSnapshot: ScanSnapshot;
  diff: ScanDiffResult;
}

export interface LogEntry {
  id: number;
  time: string;
  level: 'info' | 'mint' | 'amber' | 'crimson' | 'cyan';
  text: string;
}

export interface ProjectedLabel {
  id: string;
  kind: 'host' | 'hop' | 'matrix' | 'core' | 'ribbon';
  text: string;
  subtext?: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  selected?: boolean;
  riskScore?: number;
  portsCount?: number;
}

export interface HoverPayload {
  id: string;
  kind: 'host' | 'port' | 'hop' | 'matrix';
  title: string;
  subtitle: string;
  meta: string;
  color: string;
  x: number;
  y: number;
}
