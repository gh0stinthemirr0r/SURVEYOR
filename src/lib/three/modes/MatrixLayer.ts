import * as THREE from 'three';
import type { HostScanResult, ProjectedLabel, ScanDiffResult } from '../../types';
import { riskColorCss, riskColorHex, type PickableEntry } from './TopologyLayer';

interface PillarRig {
  group: THREE.Group;
  bar: THREE.Mesh;
  targetHeight: number;
  ring?: THREE.Mesh;
  ip: string;
}

export class MatrixLayer {
  public readonly group = new THREE.Group();
  private content = new THREE.Group();
  private pillars: PillarRig[] = [];
  private pickables: THREE.Object3D[] = [];
  private hosts: HostScanResult[] = [];
  private diff: ScanDiffResult | null = null;
  private isDiffView = false;

  constructor() {
    this.group.add(this.content);
  }

  public setData(hosts: HostScanResult[], diff: ScanDiffResult | null, preferDiff: boolean) {
    this.hosts = hosts;
    this.diff = diff;
    this.isDiffView = preferDiff && !!diff;
    this.rebuild();
  }

  public getPickables(): THREE.Object3D[] {
    return this.pickables;
  }

  private clear() {
    while (this.content.children.length > 0) {
      const child = this.content.children[0];
      this.content.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this.pillars = [];
    this.pickables = [];
  }

  private rebuild() {
    this.clear();

    if (this.isDiffView && this.diff) {
      this.buildDiffCity(this.diff);
    } else {
      this.buildThreatCity(this.hosts);
    }
  }

  private buildThreatCity(hosts: HostScanResult[]) {
    if (hosts.length === 0) return;
    const rows = hosts.slice(0, 16);
    const cols = 4; // Risk, Ports, CVEs, Latency
    const spacingX = 3.2;
    const spacingZ = 2.6;
    const startX = -((rows.length - 1) * spacingX) / 2;
    const startZ = -((cols - 1) * spacingZ) / 2;

    const colNames = ['RISK SCORE', 'OPEN PORTS', 'CVE COUNT', 'LATENCY'];

    rows.forEach((h, rIdx) => {
      const x = startX + rIdx * spacingX;
      const metrics = [
        { val: h.riskScore, h: Math.max(0.4, (h.riskScore / 100) * 10.5), color: riskColorHex(h.riskScore), css: riskColorCss(h.riskScore), txt: `${h.riskScore.toFixed(0)} / 100` },
        { val: h.ports.length, h: Math.max(0.4, Math.min(10, h.ports.length * 1.45)), color: 0x00d4ff, css: '#00d4ff', txt: `${h.ports.length} ports` },
        { val: h.vulnerabilities.length, h: Math.max(0.35, Math.min(10, h.vulnerabilities.length * 2.1)), color: h.vulnerabilities.length > 0 ? 0xff3b6b : 0x00f5b4, css: h.vulnerabilities.length > 0 ? '#ff3b6b' : '#00f5b4', txt: `${h.vulnerabilities.length} findings` },
        { val: h.latencyMs, h: Math.max(0.35, Math.min(9.5, h.latencyMs * 0.28)), color: 0x9d6cff, css: '#9d6cff', txt: `${h.latencyMs.toFixed(1)} ms` },
      ];

      metrics.forEach((m, cIdx) => {
        const z = startZ + cIdx * spacingZ;
        this.spawnPillar(x, z, m.h, m.color, false, cIdx === 0 && h.riskScore >= 65, {
          kind: 'matrix',
          id: `${h.ip}-${cIdx}`,
          hostIp: h.ip,
          title: `${h.ip} · ${colNames[cIdx]}`,
          subtitle: h.hostname ?? h.osGuess,
          meta: m.txt,
          color: m.css,
        });
      });
    });
  }

  private buildDiffCity(diff: ScanDiffResult) {
    const items = diff.hostDiffs.slice(0, 16);
    if (items.length === 0) return;
    const cols = 3; // Ports Δ, Services Δ, CVEs Δ
    const spacingX = 3.4;
    const spacingZ = 3.0;
    const startX = -((items.length - 1) * spacingX) / 2;
    const startZ = -((cols - 1) * spacingZ) / 2;

    items.forEach((hd, rIdx) => {
      const x = startX + rIdx * spacingX;
      const isGhost = hd.status === 'removed';
      const baseColor = hd.status === 'added' ? 0x00f5b4 : hd.status === 'removed' ? 0x00d4ff : 0xffb020;

      const entries = [
        {
          h: Math.max(0.5, (hd.newPorts.length + hd.closedPorts.length) * 1.9),
          color: hd.newPorts.length > 0 ? 0x00f5b4 : 0x00d4ff,
          css: hd.newPorts.length > 0 ? '#00f5b4' : '#00d4ff',
          label: `+${hd.newPorts.length} / -${hd.closedPorts.length} ports`,
        },
        {
          h: Math.max(0.45, Math.abs(hd.riskDelta) * 0.14 + 0.8),
          color: baseColor,
          css: `#${baseColor.toString(16).padStart(6, '0')}`,
          label: `Δ Risk ${hd.riskDelta >= 0 ? '+' : ''}${hd.riskDelta.toFixed(1)}`,
        },
        {
          h: Math.max(0.4, (hd.newVulns.length + hd.resolvedVulns.length) * 2.2),
          color: hd.newVulns.length > 0 ? 0xff3b6b : 0x00f5b4,
          css: hd.newVulns.length > 0 ? '#ff3b6b' : '#00f5b4',
          label: `+${hd.newVulns.length} / -${hd.resolvedVulns.length} CVEs`,
        },
      ];

      entries.forEach((e, cIdx) => {
        const z = startZ + cIdx * spacingZ;
        this.spawnPillar(x, z, e.h, e.color, isGhost, hd.newVulns.length > 0 && cIdx === 2, {
          kind: 'matrix',
          id: `diff-${hd.ip}-${cIdx}`,
          hostIp: hd.ip,
          title: `${hd.ip} · ${hd.status.toUpperCase()}`,
          subtitle: hd.hostname ?? 'Delta Record',
          meta: e.label,
          color: e.css,
        });
      });
    });
  }

  private spawnPillar(
    x: number,
    z: number,
    height: number,
    colorHex: number,
    wireframeGhost: boolean,
    alertRing: boolean,
    pickable: PickableEntry,
  ) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const geo = new THREE.BoxGeometry(1.35, 1, 1.35);
    geo.translate(0, 0.5, 0);

    const mat = wireframeGhost
      ? new THREE.MeshBasicMaterial({
          color: colorHex,
          wireframe: true,
          transparent: true,
          opacity: 0.72,
        })
      : new THREE.MeshStandardMaterial({
          color: 0x09111e,
          emissive: colorHex,
          emissiveIntensity: 0.85,
          transparent: true,
          opacity: 0.86,
          roughness: 0.18,
          metalness: 0.75,
        });

    const bar = new THREE.Mesh(geo, mat);
    bar.scale.y = 0.05;
    bar.userData.pickable = pickable;
    this.pickables.push(bar);
    group.add(bar);

    // Bright glowing top cap
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.12, 1.42),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 }),
    );
    cap.position.y = 1;
    bar.add(cap);

    let ring: THREE.Mesh | undefined;
    if (alertRing) {
      ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.15, 0.05, 8, 32),
        new THREE.MeshBasicMaterial({
          color: 0xff3b6b,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = height + 0.8;
      group.add(ring);
    }

    this.content.add(group);
    this.pillars.push({ group, bar, targetHeight: height, ring, ip: pickable.hostIp ?? '' });
  }

  public update(elapsed: number, delta: number) {
    for (const p of this.pillars) {
      const cur = p.bar.scale.y;
      p.bar.scale.y = cur + (p.targetHeight - cur) * Math.min(1, delta * 5.2);
      if (p.ring) {
        const pulse = 1 + Math.sin(elapsed * 5.2) * 0.18;
        p.ring.scale.setScalar(pulse);
        p.ring.position.y = p.targetHeight + 0.85 + Math.sin(elapsed * 3) * 0.18;
      }
    }
  }

  public projectLabels(camera: THREE.Camera, width: number, height: number, showLabels: boolean): ProjectedLabel[] {
    if (!showLabels) return [];
    const out: ProjectedLabel[] = [];
    const seen = new Set<string>();
    const v = new THREE.Vector3();

    for (const p of this.pillars) {
      if (!p.ip || seen.has(p.ip)) continue;
      seen.add(p.ip);
      v.set(p.group.position.x, p.targetHeight + 1.4, p.group.position.z).project(camera);
      if (v.z <= -1 || v.z >= 1) continue;
      out.push({
        id: `m-${p.ip}`,
        kind: 'matrix',
        text: p.ip.split('.').slice(-2).join('.'),
        color: '#9ad0dc',
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height,
        visible: true,
      });
    }
    return out;
  }
}
