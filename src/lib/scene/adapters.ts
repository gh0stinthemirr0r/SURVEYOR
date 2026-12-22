import { hostName, ms, plural, portProduct, RISK_LABEL, riskBand, SEVERITY_LABEL, severityRank, worstOnPort } from '../format';
import type { HostScanResult, ScanDiffResult, ScanSnapshot } from '../types';
import { SHAPES, type HostShape } from './geometry';
import type { MapHost } from './MapModel';

const shapeOf = (type: string): HostShape => (type in SHAPES ? (type as HostShape) : 'workstation');

export function toMapHost(h: HostScanResult, change: MapHost['change'] = null): MapHost {
  const name = hostName(h);
  return {
    ip: h.ip,
    name,
    shape: shapeOf(h.deviceType),
    ghost: !h.online || change === 'removed',
    risk: riskBand(h.riskScore),
    riskScore: h.riskScore,
    summary: [
      name === h.ip ? h.osGuess : `${h.ip}, ${h.osGuess}`,
      h.online ? `${plural(h.ports.length, 'open port')}, ${ms(h.latencyMs)}` : 'Offline',
      `${RISK_LABEL[riskBand(h.riskScore)]} (${Math.round(h.riskScore)} of 100)`,
    ],
    ports: h.ports.map((p) => ({
      port: p.port,
      title: `Port ${p.port} ${p.service}`,
      detail: [portProduct(p), p.tls ? `${p.tls.protocolVersion}, grade ${p.tls.grade}` : ''].filter(Boolean).join(', '),
      severity: worstOnPort(h, p.port),
    })),
    findings: [...h.vulnerabilities]
      .sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || b.cvss - a.cvss)
      .map((v) => ({
        severity: v.severity,
        title: v.title,
        detail: `${SEVERITY_LABEL[v.severity]}, CVSS ${v.cvss.toFixed(1)}${v.port ? `, port ${v.port}` : ''}`,
      })),
    change,
  };
}

/** The newer snapshot, plus whatever disappeared since the older one. */
export function changedMapHosts(diff: ScanDiffResult, snapshots: ScanSnapshot[]): MapHost[] {
  const status = new Map(diff.hostDiffs.map((d) => [d.ip, d.status]));
  const current = snapshots.find((s) => s.id === diff.targetId)?.hosts ?? [];
  const previous = snapshots.find((s) => s.id === diff.baselineId)?.hosts ?? [];
  const removed = diff.hostDiffs
    .filter((d) => d.status === 'removed')
    .map((d) => {
      const known = previous.find((h) => h.ip === d.ip);
      if (known) return toMapHost(known, 'removed');
      const name = hostName(d);
      return {
        ip: d.ip,
        name,
        shape: 'server',
        ghost: true,
        risk: 'low',
        riskScore: 0,
        summary: [d.ip, d.previousOs ?? 'Unknown system'],
        ports: [],
        findings: [],
        change: 'removed',
      } satisfies MapHost;
    });
  return [...current.map((h) => toMapHost(h, status.get(h.ip) ?? null)), ...removed];
}
