import * as THREE from 'three';
import type { ProjectedLabel, TrafficMetricTick } from '../../types';

interface RibbonDef {
  key: 'latencyMs' | 'responseTimeMs' | 'throughputMbps' | 'jitterMs' | 'packetLossPct';
  label: string;
  unit: string;
  color: number;
  css: string;
  zOffset: number;
  maxVal: number;
}

const RIBBONS: RibbonDef[] = [
  { key: 'latencyMs', label: 'LATENCY', unit: 'ms', color: 0x00f5b4, css: '#00f5b4', zOffset: -8.0, maxVal: 120 },
  { key: 'responseTimeMs', label: 'RESPONSE', unit: 'ms', color: 0x00d4ff, css: '#00d4ff', zOffset: -4.0, maxVal: 200 },
  { key: 'throughputMbps', label: 'THROUGHPUT', unit: 'Mbps', color: 0x9d6cff, css: '#9d6cff', zOffset: 0.0, maxVal: 250 },
  { key: 'jitterMs', label: 'JITTER', unit: 'ms', color: 0xffb020, css: '#ffb020', zOffset: 4.0, maxVal: 40 },
  { key: 'packetLossPct', label: 'LOSS', unit: '%', color: 0xff3b6b, css: '#ff3b6b', zOffset: 8.0, maxVal: 100 },
];

const SAMPLES = 48;
const WIDTH = 26;
const MAX_H = 6.2;

interface RibbonRig {
  def: RibbonDef;
  curtain: THREE.Mesh;
  crest: THREE.Line;
  curtainPos: Float32Array;
  crestPos: Float32Array;
  beacon: THREE.Mesh;
  values: number[];
}

interface TunnelPacket {
  mesh: THREE.Mesh;
  t: number;
  speed: number;
  direction: 1 | -1;
  arcHeight: number;
}

export class TelemetryLayer {
  public readonly group = new THREE.Group();
  private ribbons: RibbonRig[] = [];
  private sourceOrb!: THREE.Mesh;
  private targetOrb!: THREE.Mesh;
  private packets: TunnelPacket[] = [];
  private active = false;
  private latestValues: Record<string, number> = {};

  constructor() {
    this.buildBasePlatform();
    this.buildRibbons();
    this.buildPacketTunnel();
  }

  private buildBasePlatform() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH + 4, 21),
      new THREE.MeshBasicMaterial({
        color: 0x07131f,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.08;
    this.group.add(floor);

    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(WIDTH + 4, 0.05, 21)),
      new THREE.LineBasicMaterial({ color: 0x00d4ff, transparent: true, opacity: 0.35 }),
    );
    frame.position.y = 0.1;
    this.group.add(frame);
  }

  private buildRibbons() {
    for (const def of RIBBONS) {
      const curtainPos = new Float32Array(SAMPLES * 2 * 3);
      const crestPos = new Float32Array(SAMPLES * 3);
      const indices: number[] = [];

      for (let i = 0; i < SAMPLES - 1; i++) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }

      const curtainGeo = new THREE.BufferGeometry();
      curtainGeo.setAttribute('position', new THREE.BufferAttribute(curtainPos, 3));
      curtainGeo.setIndex(indices);

      const curtainMat = new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const curtain = new THREE.Mesh(curtainGeo, curtainMat);
      this.group.add(curtain);

      const crestGeo = new THREE.BufferGeometry();
      crestGeo.setAttribute('position', new THREE.BufferAttribute(crestPos, 3));
      const crestMat = new THREE.LineBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: 0.98,
      });
      const crest = new THREE.Line(crestGeo, crestMat);
      this.group.add(crest);

      // Leading edge glowing beacon orb
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshBasicMaterial({ color: def.color }),
      );
      this.group.add(beacon);

      const values = new Array<number>(SAMPLES).fill(0);
      const rig: RibbonRig = { def, curtain, crest, curtainPos, crestPos, beacon, values };
      this.ribbons.push(rig);
      this.syncRibbonGeometry(rig);
    }
  }

  private buildPacketTunnel() {
    const srcGeo = new THREE.IcosahedronGeometry(1.05, 1);
    const srcMat = new THREE.MeshStandardMaterial({
      color: 0x062925,
      emissive: 0x00f5b4,
      emissiveIntensity: 1.5,
      flatShading: true,
      roughness: 0.2,
    });
    this.sourceOrb = new THREE.Mesh(srcGeo, srcMat);
    this.sourceOrb.position.set(-WIDTH / 2 - 2.2, 8.6, 0);
    this.group.add(this.sourceOrb);

    const tgtGeo = new THREE.OctahedronGeometry(1.15, 0);
    const tgtMat = new THREE.MeshStandardMaterial({
      color: 0x0c1836,
      emissive: 0x00d4ff,
      emissiveIntensity: 1.5,
      flatShading: true,
      roughness: 0.2,
    });
    this.targetOrb = new THREE.Mesh(tgtGeo, tgtMat);
    this.targetOrb.position.set(WIDTH / 2 + 2.2, 8.6, 0);
    this.group.add(this.targetOrb);

    // Subtle bridge guide lines
    const curve = new THREE.CatmullRomCurve3([
      this.sourceOrb.position.clone(),
      new THREE.Vector3(0, 10.6, 0),
      this.targetOrb.position.clone(),
    ]);
    const guide = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 40, 0.04, 6, false),
      new THREE.MeshBasicMaterial({
        color: 0x00d4ff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.group.add(guide);

    // Orbiting packets along the live test tunnel
    for (let i = 0; i < 12; i++) {
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 10),
        new THREE.MeshBasicMaterial({
          color: dir === 1 ? 0x00f5b4 : 0x00d4ff,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.9,
        }),
      );
      this.group.add(mesh);
      this.packets.push({
        mesh,
        t: Math.random(),
        speed: 0.35 + Math.random() * 0.3,
        direction: dir,
        arcHeight: 1.5 + (i % 3) * 0.65,
      });
    }
  }

  public setTicks(ticks: TrafficMetricTick[], isRunning: boolean) {
    this.active = isRunning;
    for (const rig of this.ribbons) {
      const slice = ticks.slice(-SAMPLES);
      const padCount = Math.max(0, SAMPLES - slice.length);
      const next: number[] = new Array(padCount).fill(0);
      for (const t of slice) {
        next.push(t[rig.def.key]);
      }
      rig.values = next;
      const last = slice[slice.length - 1];
      this.latestValues[rig.def.key] = last ? last[rig.def.key] : 0;
      this.syncRibbonGeometry(rig);
    }
  }

  private syncRibbonGeometry(rig: RibbonRig) {
    const peak = Math.max(rig.def.maxVal, ...rig.values);
    const z = rig.def.zOffset;

    for (let i = 0; i < SAMPLES; i++) {
      const x = -WIDTH / 2 + (i / (SAMPLES - 1)) * WIDTH;
      const val = rig.values[i] ?? 0;
      const h = 0.22 + (val / Math.max(1, peak)) * MAX_H;

      const bi = i * 2 * 3;
      rig.curtainPos[bi] = x;
      rig.curtainPos[bi + 1] = 0.14;
      rig.curtainPos[bi + 2] = z;

      rig.curtainPos[bi + 3] = x;
      rig.curtainPos[bi + 4] = h;
      rig.curtainPos[bi + 5] = z;

      const ci = i * 3;
      rig.crestPos[ci] = x;
      rig.crestPos[ci + 1] = h;
      rig.crestPos[ci + 2] = z;
    }

    (rig.curtain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (rig.crest.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    rig.beacon.position.set(
      WIDTH / 2,
      rig.crestPos[(SAMPLES - 1) * 3 + 1],
      z,
    );
  }

  public update(elapsed: number, delta: number) {
    this.sourceOrb.rotation.y += delta * (this.active ? 1.5 : 0.45);
    this.targetOrb.rotation.y -= delta * (this.active ? 1.3 : 0.4);

    // Subtle idle ambient shimmer when no live test is running
    if (!this.active && Object.values(this.latestValues).every((v) => v === 0)) {
      for (let r = 0; r < this.ribbons.length; r++) {
        const rig = this.ribbons[r];
        const z = rig.def.zOffset;
        for (let i = 0; i < SAMPLES; i++) {
          const x = -WIDTH / 2 + (i / (SAMPLES - 1)) * WIDTH;
          const h = 0.55 + Math.sin(i * 0.26 + elapsed * 1.4 + r * 0.9) * 0.35 + Math.cos(i * 0.12 - elapsed * 0.8) * 0.22;
          rig.curtainPos[i * 6 + 4] = h;
          rig.crestPos[i * 3 + 1] = h;
        }
        (rig.curtain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (rig.crest.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        rig.beacon.position.set(WIDTH / 2, rig.crestPos[(SAMPLES - 1) * 3 + 1], z);
      }
    }

    const latLoss = this.latestValues.packetLossPct ?? 0;
    for (const p of this.packets) {
      const speedMult = this.active ? 1.65 : 0.55;
      p.t = (p.t + delta * p.speed * speedMult) % 1;
      const u = p.direction === 1 ? p.t : 1 - p.t;
      const x = THREE.MathUtils.lerp(this.sourceOrb.position.x, this.targetOrb.position.x, u);
      const arc = Math.sin(u * Math.PI) * p.arcHeight * p.direction;
      const y = 8.6 + Math.sin(u * Math.PI) * 1.9;
      p.mesh.position.set(x, y, arc);

      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      if (this.active && latLoss > 10 && Math.random() < 0.08) {
        mat.color.setHex(0xff3b6b);
      } else {
        mat.color.setHex(p.direction === 1 ? 0x00f5b4 : 0x00d4ff);
      }
    }
  }

  public projectLabels(camera: THREE.Camera, width: number, height: number, showLabels: boolean): ProjectedLabel[] {
    if (!showLabels) return [];
    const out: ProjectedLabel[] = [];
    const v = new THREE.Vector3();

    for (const rig of this.ribbons) {
      v.set(-WIDTH / 2 - 0.8, 1.35, rig.def.zOffset).project(camera);
      if (v.z > -1 && v.z < 1) {
        const val = this.latestValues[rig.def.key];
        out.push({
          id: `ribbon-${rig.def.key}`,
          kind: 'ribbon',
          text: rig.def.label,
          subtext: val !== undefined ? `${val.toFixed(1)} ${rig.def.unit}` : 'IDLE',
          color: rig.def.css,
          x: (v.x * 0.5 + 0.5) * width,
          y: (-v.y * 0.5 + 0.5) * height,
          visible: true,
        });
      }
    }
    return out;
  }
}
