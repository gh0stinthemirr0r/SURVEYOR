import type { HostScanResult, PortInfo, ScanSnapshot, Severity, VulnerabilityMatch } from './types';

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
};

export const severityRank = (s: Severity): number => SEVERITIES.indexOf(s);

export const severityVar = (s: Severity): string => `var(--${s === 'info' ? 'low' : s})`;

export type RiskBand = 'high' | 'elevated' | 'low';

export function riskBand(score: number): RiskBand {
  if (score >= 65) return 'high';
  if (score >= 30) return 'elevated';
  return 'low';
}

export const RISK_LABEL: Record<RiskBand, string> = {
  high: 'High risk',
  elevated: 'Elevated risk',
  low: 'Low risk',
};

export const RISK_VAR: Record<RiskBand, string> = {
  high: 'var(--critical)',
  elevated: 'var(--medium)',
  low: 'var(--low)',
};

const DEVICE_LABEL: Record<string, string> = {
  router: 'Router',
  server: 'Server',
  database: 'Database',
  workstation: 'Workstation',
};

export const deviceLabel = (type: string): string => DEVICE_LABEL[type] ?? 'Other';

/** Short name when reverse DNS gave one, otherwise the address. */
export function hostName(h: { ip: string; hostname: string | null }): string {
  return h.hostname ? h.hostname.split('.')[0] : h.ip;
}

/** Sorts 10.0.0.9 before 10.0.0.10. */
export function compareIp(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const ms = (v: number): string => `${v.toFixed(1)} ms`;

export const signed = (v: number, digits = 1): string => {
  const abs = Math.abs(v).toFixed(digits);
  if (Number(abs) === 0) return '0';
  return `${v > 0 ? '+' : '−'}${abs}`;
};

export function dateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const seconds = (total: number): string => {
  const s = Math.max(0, Math.round(total));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const portProduct = (p: PortInfo): string => [p.product, p.version].filter(Boolean).join(' ');

export function countBySeverity(list: VulnerabilityMatch[]): Record<Severity, number> {
  const out: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const v of list) out[v.severity] += 1;
  return out;
}

export function worstOnPort(host: HostScanResult, port: number): Severity | null {
  let worst: Severity | null = null;
  for (const v of host.vulnerabilities) {
    if (v.port !== port) continue;
    if (!worst || severityRank(v.severity) < severityRank(worst)) worst = v.severity;
  }
  return worst;
}

export const isSampleSnapshot = (s: ScanSnapshot): boolean => s.id.startsWith('demo-');
