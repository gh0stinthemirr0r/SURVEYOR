import * as THREE from 'three';
import type { HostScanResult, ProjectedLabel } from '../../types';

export interface PickableEntry {
  kind: 'host' | 'port' | 'hop' | 'matrix';
  id: string;
  hostIp?: string;
  title: string;
  subtitle: string;
  meta: string;
  color: string;
  worldPos?: () => THREE.Vector3;
}

export function riskColorHex(score: number): number {
  if (score >= 65) return 0xff3b6b;
  if (score >= 30) return 0xffb020;
  return 0x00f5b4;
}

export function riskColorCss(score: number): string {
  if (score >= 65) return '#ff3b6b';
  if (score >= 30) return '#ffb020';
  return '#00f5b4';
}

export function portCategoryColor(category: string, hasTls: boolean): number {
  if (hasTls) return 0x9d6cff;
  switch (category) {
    case 'web':
      return 0x00f5b4;
    case 'remote':
      return 0x00d4ff;
    case 'database':
      return 0xffb020;
    case 'legacy':
      return 0xff3b6b;
    case 'infra':
      return 0x56b6ff;
    default:
      return 0x62f6d6;
  }
}

interface HostNodeRig {
  host: HostScanResult;
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  wireMesh: THREE.Mesh;
  baseRing: THREE.Mesh;
  haloMesh: THREE.Mesh;
  anchorPos: THREE.Vector3;
  satellites: Array<{
    pivot: THREE.Group;
    mesh: THREE.Mesh;
    speed: number;
    phase: number;
  }>;
  arcLine: THREE.Mesh;
  curve: THREE.CatmullRomCurve3;
  pulses: Array<{
    mesh: THREE.Mesh;
    t: number;
    speed: number;
  }>;
  bobPhase: number;
  targetScale: number;
}

export class TopologyLayer {
  public readonly group = new THREE.Group();
  private coreGroup = new THREE.Group();
  private coreRings: THREE.Mesh[] = [];
  private coreCrystal!: THREE.Mesh;
  private beaconBeam!: THREE.Mesh;
  private reticleGroup = new THREE.Group();
  private hostRigs = new Map<string, HostNodeRig>();
  private hostsGroup = new THREE.Group();
  private arcsGroup = new THREE.Group();
  private selectedIp: string | null = null;
  private hoveredId: string | null = null;
  private pickables: THREE.Object3D[] = [];

  constructor() {
    this.buildCore();
    this.buildReticle();
    this.group.add(this.arcsGroup);
    this.group.add(this.hostsGroup);
    this.group.add(this.coreGroup);
    this.group.add(this.reticleGroup);
  }

  private buildCore() {
    // Inner glowing icosahedron crystal
    const crystalGeo = new THREE.IcosahedronGeometry(1.15, 1);
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x0a2e2c,
      emissive: 0x00f5b4,
      emissiveIntensity: 1.45,
      roughness: 0.18,
      metalness: 0.8,
      flatShading: true,
    });
    this.coreCrystal = new THREE.Mesh(crystalGeo, crystalMat);
    this.coreCrystal.position.y = 2.6;
    this.coreGroup.add(this.coreCrystal);

    // Outer crystalline wireframe shell
    const shellGeo = new THREE.IcosahedronGeometry(1.55, 1);
    const shellMat = new THREE.MeshBasicMaterial({
      color: 0x00d4ff,
      wireframe: true,
      transparent: true,
      opacity: 0.32,
    });
    const shell = new THREE.Mesh(shellGeo, shellMat);
    shell.position.y = 2.6;
    this.coreCrystal.add(shell);

    // Three counter-rotating precision gyroscope rings
    const ringConfigs = [
      { r: 2.35, tube: 0.045, color: 0x00f5b4, rx: Math.PI / 2.2, rz: 0.2 },
      { r: 2.95, tube: 0.032, color: 0x00d4ff, rx: Math.PI / 3.1, rz: -0.55 },
      { r: 3.55, tube: 0.024, color: 0x9d6cff, rx: -Math.PI / 4, rz: 0.85 },
    ];
    for (const rc of ringConfigs) {
      const geo = new THREE.TorusGeometry(rc.r, rc.tube, 12, 96);
      const mat = new THREE.MeshBasicMaterial({
        color: rc.color,
        transparent: true,
        opacity: 0.85,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 2.6;
      mesh.rotation.set(rc.rx, 0, rc.rz);
      this.coreRings.push(mesh);
      this.coreGroup.add(mesh);
    }

    // Ground pedestal ring
    const baseGeo = new THREE.RingGeometry(1.8, 2.2, 64);
    const baseMat = new THREE.MeshBasicMaterial({
      color: 0x00f5b4,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.06;
    this.coreGroup.add(base);

    // Vertical holographic beacon spire
    const beamGeo = new THREE.CylinderGeometry(0.06, 0.72, 18, 24, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x00f5b4,
      transparent: true,
      opacity: 0.09,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, beamMat);
    this.beaconBeam.position.y = 9.0;
    this.coreGroup.add(this.beaconBeam);
  }

  private buildReticle() {
    this.reticleGroup.visible = false;
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.25, 48),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    outer.rotation.x = -Math.PI / 2;
    this.reticleGroup.add(outer);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.58, 4),
      new THREE.MeshBasicMaterial({
        color: 0x00f5b4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    inner.rotation.x = -Math.PI / 2;
    this.reticleGroup.add(inner);

    const bracketMat = new THREE.MeshBasicMaterial({
      color: 0x00d4ff,
      transparent: true,
      opacity: 0.9,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.65), bracketMat);
      tick.position.set(Math.cos(a) * 2.55, 0.05, Math.sin(a) * 2.55);
      tick.rotation.y = -a + Math.PI / 2;
      this.reticleGroup.add(tick);
    }
  }

  public setHosts(hosts: HostScanResult[]) {
    // Clear existing rigs cleanly
    for (const rig of this.hostRigs.values()) {
      this.hostsGroup.remove(rig.group);
      this.arcsGroup.remove(rig.arcLine);
      for (const p of rig.pulses) {
        this.arcsGroup.remove(p.mesh);
      }
      this.disposeGroup(rig.group);
      rig.arcLine.geometry.dispose();
      (rig.arcLine.material as THREE.Material).dispose();
    }
    this.hostRigs.clear();
    this.pickables = [];

    const count = hosts.length;
    if (count === 0) return;

    // Sort so routers sit on inner ring, servers mid ring, workstations/databases spread cleanly
    const sorted = [...hosts].sort((a, b) => {
      const rank = (d: string) => (d === 'router' ? 0 : d === 'server' ? 1 : d === 'database' ? 2 : 3);
      return rank(a.deviceType) - rank(b.deviceType) || a.ip.localeCompare(b.ip);
    });

    sorted.forEach((host, idx) => {
      const ringFactor =
        host.deviceType === 'router'
          ? 10.5
          : count <= 6
            ? 14.5
            : idx % 2 === 0
              ? 14.2 + (idx / Math.max(1, count)) * 3.5
              : 20.5 + (idx / Math.max(1, count)) * 3.5;

      const angle = (idx / count) * Math.PI * 2 + (host.deviceType === 'router' ? 0.2 : 0.45);
      const x = Math.cos(angle) * ringFactor;
      const z = Math.sin(angle) * ringFactor;
      const elevation = 2.0 + Math.min(4.8, (host.riskScore / 100) * 3.6 + host.ports.length * 0.18);

      const rig = this.createHostRig(host, new THREE.Vector3(x, elevation, z), idx);
      this.hostRigs.set(host.ip, rig);
      this.hostsGroup.add(rig.group);
      this.arcsGroup.add(rig.arcLine);
      for (const p of rig.pulses) {
        this.arcsGroup.add(p.mesh);
      }
    });

    this.updateSelectionVisual();
  }

  private createHostRig(host: HostScanResult, pos: THREE.Vector3, seed: number): HostNodeRig {
    const group = new THREE.Group();
    group.position.copy(pos);

    const colorHex = riskColorHex(host.riskScore);
    const cssColor = riskColorCss(host.riskScore);
    const size = host.deviceType === 'router' ? 1.15 : host.deviceType === 'database' ? 1.0 : 0.92;

    let geo: THREE.BufferGeometry;
    switch (host.deviceType) {
      case 'router':
        geo = new THREE.OctahedronGeometry(size, 0);
        break;
      case 'database':
        geo = new THREE.CylinderGeometry(size * 0.72, size * 0.72, size * 1.45, 8);
        break;
      case 'server':
        geo = new THREE.DodecahedronGeometry(size * 0.92, 0);
        break;
      default:
        geo = new THREE.IcosahedronGeometry(size * 0.88, 0);
        break;
    }

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x0b1524,
      emissive: colorHex,
      emissiveIntensity: host.online ? 0.95 : 0.2,
      roughness: 0.22,
      metalness: 0.82,
      flatShading: true,
    });
    const bodyMesh = new THREE.Mesh(geo, bodyMat);
    const entry: PickableEntry = {
      kind: 'host',
      id: host.ip,
      hostIp: host.ip,
      title: host.ip,
      subtitle: host.hostname ?? host.osGuess,
      meta: `${host.ports.length} open port(s) · Risk ${host.riskScore.toFixed(0)} · ${host.latencyMs.toFixed(1)} ms`,
      color: cssColor,
    };
    bodyMesh.userData.pickable = entry;
    this.pickables.push(bodyMesh);
    group.add(bodyMesh);

    const wireMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });
    const wireMesh = new THREE.Mesh(geo, wireMat);
    wireMesh.scale.setScalar(1.24);
    group.add(wireMesh);

    // Subtle energy halo around high/medium risk nodes
    const haloGeo = new THREE.TorusGeometry(size * 1.55, 0.032, 8, 48);
    const haloMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: host.riskScore >= 65 ? 0.85 : host.riskScore >= 30 ? 0.55 : 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.rotation.x = Math.PI / 2;
    group.add(haloMesh);

    // Ground drop pillar + floor ring
    const pillarGeo = new THREE.CylinderGeometry(0.025, 0.025, pos.y, 8);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = -pos.y / 2;
    group.add(pillar);

    const baseRingGeo = new THREE.RingGeometry(0.9, 1.18, 32);
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
    baseRing.rotation.x = -Math.PI / 2;
    baseRing.position.y = -pos.y + 0.05;
    group.add(baseRing);

    // Orbiting port satellites
    const satellites: HostNodeRig['satellites'] = [];
    const maxSat = Math.min(host.ports.length, 10);
    for (let i = 0; i < maxSat; i++) {
      const p = host.ports[i];
      const pColor = portCategoryColor(p.category, !!p.tls);
      const orbitRadius = size * 1.9 + (i % 2) * 0.48;
      const tilt = ((i % 3) - 1) * 0.42;

      const pivot = new THREE.Group();
      pivot.rotation.set(tilt, 0, ((i % 2) * 2 - 1) * 0.25);

      const satGeo = p.tls
        ? new THREE.OctahedronGeometry(0.19, 0)
        : new THREE.SphereGeometry(0.15, 10, 10);
      const satMat = new THREE.MeshBasicMaterial({ color: pColor });
      const satMesh = new THREE.Mesh(satGeo, satMat);
      const phase = (i / Math.max(1, maxSat)) * Math.PI * 2;
      satMesh.position.set(Math.cos(phase) * orbitRadius, 0, Math.sin(phase) * orbitRadius);

      satMesh.userData.pickable = {
        kind: 'port',
        id: `${host.ip}:${p.port}`,
        hostIp: host.ip,
        title: `${host.ip}:${p.port} (${p.service.toUpperCase()})`,
        subtitle: [p.product, p.version].filter(Boolean).join(' ') || p.category,
        meta: `${p.protocol.toUpperCase()} · ${p.responseTimeMs.toFixed(1)} ms${p.tls ? ` · TLS ${p.tls.grade}` : ''}`,
        color: `#${pColor.toString(16).padStart(6, '0')}`,
      } satisfies PickableEntry;
      this.pickables.push(satMesh);

      pivot.add(satMesh);
      group.add(pivot);
      satellites.push({
        pivot,
        mesh: satMesh,
        speed: 0.45 + (i % 4) * 0.14,
        phase,
      });
    }

    // Curved Bezier telemetry arc connecting Surveyor Core to this host
    const start = new THREE.Vector3(0, 2.6, 0);
    const mid = start
      .clone()
      .lerp(pos, 0.5)
      .add(new THREE.Vector3(0, 2.8 + pos.length() * 0.14, 0));
    const curve = new THREE.CatmullRomCurve3([start, mid, pos]);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.035, 6, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const arcLine = new THREE.Mesh(tubeGeo, tubeMat);

    // Animated packet pulses traveling along the curve
    const pulses: HostNodeRig['pulses'] = [];
    const pulseCount = host.online ? 2 : 0;
    const baseSpeed = Math.max(0.16, Math.min(0.75, 0.55 - host.latencyMs * 0.01));
    for (let i = 0; i < pulseCount; i++) {
      const pMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 8, 8),
        new THREE.MeshBasicMaterial({
          color: host.riskScore >= 65 ? 0xff7096 : 0xb5fff0,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.95,
        }),
      );
      pulses.push({
        mesh: pMesh,
        t: (i * 0.5 + seed * 0.17) % 1,
        speed: baseSpeed * (0.85 + i * 0.25),
      });
    }

    return {
      host,
      group,
      bodyMesh,
      wireMesh,
      baseRing,
      haloMesh,
      anchorPos: pos.clone(),
      satellites,
      arcLine,
      curve,
      pulses,
      bobPhase: seed * 1.13,
      targetScale: 1,
    };
  }

  public setSelectedHost(ip: string | null) {
    this.selectedIp = ip;
    this.updateSelectionVisual();
  }

  public setHovered(id: string | null) {
    this.hoveredId = id;
  }

  private updateSelectionVisual() {
    if (!this.selectedIp || !this.hostRigs.has(this.selectedIp)) {
      this.reticleGroup.visible = false;
      return;
    }
    this.reticleGroup.visible = true;
  }

  public getHostWorldPos(ip: string): THREE.Vector3 | null {
    const rig = this.hostRigs.get(ip);
    if (!rig) return null;
    return rig.group.position.clone();
  }

  public getPickables(): THREE.Object3D[] {
    return this.pickables;
  }

  public update(elapsed: number, delta: number, isScanning: boolean) {
    // Animate Surveyor Core
    this.coreCrystal.rotation.y += delta * (isScanning ? 1.8 : 0.45);
    this.coreCrystal.rotation.x = Math.sin(elapsed * 0.7) * 0.15;
    const corePulse = isScanning ? 1.9 + Math.sin(elapsed * 9) * 0.5 : 1.35 + Math.sin(elapsed * 2.2) * 0.22;
    (this.coreCrystal.material as THREE.MeshStandardMaterial).emissiveIntensity = corePulse;

    this.coreRings[0].rotation.z += delta * (isScanning ? 1.6 : 0.5);
    this.coreRings[1].rotation.x += delta * (isScanning ? -1.4 : -0.4);
    this.coreRings[2].rotation.y += delta * (isScanning ? 1.2 : 0.35);

    (this.beaconBeam.material as THREE.MeshBasicMaterial).opacity = isScanning
      ? 0.14 + Math.sin(elapsed * 7) * 0.05
      : 0.075 + Math.sin(elapsed * 1.8) * 0.02;

    // Animate host constellations
    for (const [ip, rig] of this.hostRigs) {
      const isSelected = ip === this.selectedIp;
      const isHovered = ip === this.hoveredId;
      rig.targetScale = isSelected ? 1.28 : isHovered ? 1.15 : 1.0;

      const curS = rig.group.scale.x;
      const nextS = curS + (rig.targetScale - curS) * Math.min(1, delta * 9);
      rig.group.scale.setScalar(nextS);

      const bob = Math.sin(elapsed * 1.3 + rig.bobPhase) * 0.26;
      rig.group.position.y = rig.anchorPos.y + bob;
      rig.bodyMesh.rotation.y += delta * 0.42;
      rig.wireMesh.rotation.y -= delta * 0.28;
      rig.haloMesh.rotation.z += delta * (rig.host.riskScore >= 65 ? 1.1 : 0.4);

      const bodyMat = rig.bodyMesh.material as THREE.MeshStandardMaterial;
      bodyMat.emissiveIntensity = isSelected
        ? 1.85
        : isHovered
          ? 1.45
          : rig.host.online
            ? 0.85 + Math.sin(elapsed * 2.4 + rig.bobPhase) * 0.16
            : 0.2;

      const arcMat = rig.arcLine.material as THREE.MeshBasicMaterial;
      arcMat.opacity = isSelected ? 0.85 : isHovered ? 0.62 : 0.28;

      for (const sat of rig.satellites) {
        sat.pivot.rotation.y += delta * sat.speed;
      }

      for (const p of rig.pulses) {
        p.t = (p.t + delta * p.speed) % 1;
        rig.curve.getPointAt(p.t, p.mesh.position);
      }

      if (isSelected && this.reticleGroup.visible) {
        this.reticleGroup.position.set(rig.group.position.x, rig.group.position.y - 0.1, rig.group.position.z);
        this.reticleGroup.rotation.y += delta * 1.4;
        const pulse = 1 + Math.sin(elapsed * 4.5) * 0.06;
        this.reticleGroup.scale.setScalar(pulse);
      }
    }
  }

  public projectLabels(
    camera: THREE.Camera,
    width: number,
    height: number,
    showLabels: boolean,
  ): ProjectedLabel[] {
    if (!showLabels) return [];
    const out: ProjectedLabel[] = [];
    const v = new THREE.Vector3();

    // Core label
    v.set(0, 5.2, 0).project(camera);
    if (v.z > -1 && v.z < 1) {
      out.push({
        id: '__core__',
        kind: 'core',
        text: 'SURVEYOR CORE',
        subtext: 'ORIGIN TELEMETRY HUB',
        color: '#00f5b4',
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height,
        visible: true,
      });
    }

    for (const [ip, rig] of this.hostRigs) {
      v.copy(rig.group.position);
      v.y += 2.05;
      v.project(camera);
      if (v.z <= -1 || v.z >= 1) continue;
      const sx = (v.x * 0.5 + 0.5) * width;
      const sy = (-v.y * 0.5 + 0.5) * height;
      if (sx < -80 || sx > width + 80 || sy < -60 || sy > height + 60) continue;

      out.push({
        id: ip,
        kind: 'host',
        text: ip,
        subtext: rig.host.hostname ? rig.host.hostname.split('.')[0] : rig.host.deviceType.toUpperCase(),
        color: riskColorCss(rig.host.riskScore),
        x: sx,
        y: sy,
        visible: true,
        selected: ip === this.selectedIp,
        riskScore: rig.host.riskScore,
        portsCount: rig.host.ports.length,
      });
    }
    return out;
  }

  private disposeGroup(g: THREE.Group) {
    g.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }
}
