import * as THREE from 'three';
import type { HopInfo, ProjectedLabel, RouteInfo } from '../../types';
import type { PickableEntry } from './TopologyLayer';

interface HopRig {
  hop: HopInfo;
  group: THREE.Group;
  beacon: THREE.Mesh;
  pos: THREE.Vector3;
}

interface TracerPulse {
  mesh: THREE.Mesh;
  curve: THREE.CatmullRomCurve3;
  t: number;
  speed: number;
}

export class RouteLayer {
  public readonly group = new THREE.Group();
  private content = new THREE.Group();
  private hopRigs: HopRig[] = [];
  private pulses: TracerPulse[] = [];
  private pickables: THREE.Object3D[] = [];
  private route: RouteInfo | null = null;
  private selectedHop: number | null = null;

  constructor() {
    this.group.add(this.content);
  }

  public setRoute(route: RouteInfo | null) {
    this.route = route;
    this.rebuild();
  }

  public setSelectedHop(hopNumber: number | null) {
    this.selectedHop = hopNumber;
  }

  public getPickables(): THREE.Object3D[] {
    return this.pickables;
  }

  private rebuild() {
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
    this.hopRigs = [];
    this.pulses = [];
    this.pickables = [];

    const hops = this.route?.hops ?? [];
    if (hops.length === 0) {
      // Idle local origin beacon
      const idle = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.2, 0),
        new THREE.MeshBasicMaterial({ color: 0x00d4ff, wireframe: true, transparent: true, opacity: 0.55 }),
      );
      idle.position.set(0, 3, 0);
      this.content.add(idle);
      return;
    }

    const span = Math.min(34, Math.max(18, hops.length * 3.4));
    const maxRtt = Math.max(20, ...hops.map((h) => h.avgRttMs ?? 0));

    // Origin Node
    const originPos = new THREE.Vector3(-span / 2 - 2.6, 2.2, 0);
    const originMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 1),
      new THREE.MeshStandardMaterial({
        color: 0x092420,
        emissive: 0x00f5b4,
        emissiveIntensity: 1.5,
        flatShading: true,
      }),
    );
    originMesh.position.copy(originPos);
    this.content.add(originMesh);

    const pathPoints: THREE.Vector3[] = [originPos];

    hops.forEach((hop, idx) => {
      const t = (idx + 1) / hops.length;
      const x = THREE.MathUtils.lerp(-span / 2, span / 2, t);
      const z = Math.sin(t * Math.PI * 1.35) * 4.2;
      const rttNorm = hop.avgRttMs !== null ? hop.avgRttMs / maxRtt : 0.35;
      const height = hop.timedOut ? 2.4 : 1.8 + rttNorm * 7.2;
      const pos = new THREE.Vector3(x, height, z);
      pathPoints.push(pos);

      const colorHex = hop.timedOut
        ? 0xffb020
        : hop.isDestination
          ? 0x00f5b4
          : hop.packetLossPct > 0
            ? 0xff3b6b
            : 0x00d4ff;
      const cssColor = `#${colorHex.toString(16).padStart(6, '0')}`;

      const g = new THREE.Group();
      g.position.copy(pos);

      const pylonGeo = new THREE.CylinderGeometry(0.11, 0.24, height, 10);
      const pylonMat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: hop.timedOut ? 0.14 : 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pylon = new THREE.Mesh(pylonGeo, pylonMat);
      pylon.position.y = -height / 2;
      g.add(pylon);

      const baseRing = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 0.88, 32),
        new THREE.MeshBasicMaterial({
          color: colorHex,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      baseRing.rotation.x = -Math.PI / 2;
      baseRing.position.y = -height + 0.06;
      g.add(baseRing);

      const beaconGeo = hop.isDestination
        ? new THREE.OctahedronGeometry(1.15, 0)
        : hop.timedOut
          ? new THREE.OctahedronGeometry(0.62, 0)
          : new THREE.DodecahedronGeometry(0.65, 0);
      const beaconMat = hop.timedOut
        ? new THREE.MeshBasicMaterial({ color: colorHex, wireframe: true, transparent: true, opacity: 0.8 })
        : new THREE.MeshStandardMaterial({
            color: 0x0c1624,
            emissive: colorHex,
            emissiveIntensity: hop.isDestination ? 1.75 : 1.15,
            flatShading: true,
            roughness: 0.2,
          });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      const entry: PickableEntry = {
        kind: 'hop',
        id: String(hop.hopNumber),
        title: `Hop #${hop.hopNumber} · ${hop.ip ?? 'Request Timed Out'}`,
        subtitle: hop.hostname ?? hop.asnHint ?? (hop.timedOut ? 'No ICMP reply' : 'Router'),
        meta:
          hop.avgRttMs !== null
            ? `Avg ${hop.avgRttMs.toFixed(1)} ms · Loss ${hop.packetLossPct.toFixed(0)}%`
            : '100% packet loss',
        color: cssColor,
      };
      beacon.userData.pickable = entry;
      this.pickables.push(beacon);
      g.add(beacon);

      this.content.add(g);
      this.hopRigs.push({ hop, group: g, beacon, pos });
    });

    // Parabolic fiber-optic arcs connecting consecutive hops
    for (let i = 0; i < pathPoints.length - 1; i++) {
      const a = pathPoints[i];
      const b = pathPoints[i + 1];
      const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 2.2, 0));
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      const isLost = hops[i]?.timedOut ?? false;
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, isLost ? 0.025 : 0.055, 6, false),
        new THREE.MeshBasicMaterial({
          color: isLost ? 0xffb020 : 0x00d4ff,
          transparent: true,
          opacity: isLost ? 0.25 : 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.content.add(tube);

      const pulse = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 10, 10),
        new THREE.MeshBasicMaterial({
          color: isLost ? 0xffb020 : 0xc2fff0,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.content.add(pulse);
      this.pulses.push({
        mesh: pulse,
        curve,
        t: (i * 0.22) % 1,
        speed: isLost ? 0.35 : 0.85,
      });
    }
  }

  public update(elapsed: number, delta: number) {
    for (const rig of this.hopRigs) {
      const isSel = rig.hop.hopNumber === this.selectedHop;
      rig.beacon.rotation.y += delta * (isSel ? 2.2 : 0.7);
      const targetS = isSel ? 1.45 : 1.0;
      const cur = rig.beacon.scale.x;
      rig.beacon.scale.setScalar(cur + (targetS - cur) * Math.min(1, delta * 8));
      rig.group.position.y = rig.pos.y + Math.sin(elapsed * 1.6 + rig.hop.hopNumber * 0.7) * 0.16;
    }
    for (const p of this.pulses) {
      p.t = (p.t + delta * p.speed) % 1;
      p.curve.getPointAt(p.t, p.mesh.position);
    }
  }

  public projectLabels(camera: THREE.Camera, width: number, height: number, showLabels: boolean): ProjectedLabel[] {
    if (!showLabels) return [];
    const out: ProjectedLabel[] = [];
    const v = new THREE.Vector3();
    for (const rig of this.hopRigs) {
      v.copy(rig.group.position);
      v.y += 1.45;
      v.project(camera);
      if (v.z <= -1 || v.z >= 1) continue;
      out.push({
        id: `hop-${rig.hop.hopNumber}`,
        kind: 'hop',
        text: `#${rig.hop.hopNumber} ${rig.hop.ip ?? '* * *'}`,
        subtext: rig.hop.avgRttMs !== null ? `${rig.hop.avgRttMs.toFixed(1)} ms` : 'TIMEOUT',
        color: rig.hop.timedOut ? '#ffb020' : rig.hop.isDestination ? '#00f5b4' : '#00d4ff',
        x: (v.x * 0.5 + 0.5) * width,
        y: (-v.y * 0.5 + 0.5) * height,
        visible: true,
        selected: rig.hop.hopNumber === this.selectedHop,
      });
    }
    return out;
  }
}
