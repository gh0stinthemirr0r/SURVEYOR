import * as THREE from 'three';
import type { Severity } from '../types';
import {
  flatFrame,
  flatRect,
  GroundText,
  type HostShape,
  plateGeometry,
  SHAPE_HEIGHT,
  SHAPES,
} from './geometry';
import { boxCorners, type LabelSpec, type Pick, type SceneModel } from './model';
import { type ScenePalette, severityColor } from './palette';

export type MapReading = 'network' | 'findings' | 'changes';

export interface MapPort {
  port: number;
  title: string;
  detail: string;
  severity: Severity | null;
}

export interface MapFinding {
  severity: Severity;
  title: string;
  detail: string;
}

export interface MapHost {
  ip: string;
  name: string;
  shape: HostShape;
  /** Drawn translucent: offline, or no longer present. */
  ghost: boolean;
  risk: 'low' | 'elevated' | 'high';
  riskScore: number;
  summary: string[];
  ports: MapPort[];
  /** Worst first. */
  findings: MapFinding[];
  change: 'added' | 'removed' | 'changed' | null;
}

const ZONES: Array<{ shape: HostShape; title: string }> = [
  { shape: 'router', title: 'Routers' },
  { shape: 'server', title: 'Servers' },
  { shape: 'database', title: 'Databases' },
  { shape: 'workstation', title: 'Workstations' },
];

const CELL_X = 2.75;
const CELL_Z = 3.15;
const PLATE = { w: 2.05, h: 0.12, d: 1.6 };
const PAD_X = 0.5;
const PAD_BACK = 0.4;
const PORT_Z = PLATE.d / 2 + 0.17;
const AISLE_Z = PLATE.d / 2 + 0.55;
const CAPTION = 1.05;
const ZONE_GAP = 1.3;
const BUS_GAP = 0.75;
const SCANNER_GAP = 1.7;
const MAX_TILES = 9;
/** Distance between neighbouring hosts, for deciding how many names fit. */
export const HOST_PITCH = CELL_X;
const CHANGE_LABEL = { added: 'Added', removed: 'Removed', changed: 'Changed' };
const BLOCK = { w: 1.12, h: 0.36, d: 1.0, gap: 0.07 };

interface Seg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

type Batch = THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;

interface Bodies {
  mesh: Batch;
  slots: number[];
}

interface Slot {
  host: MapHost;
  x: number;
  z: number;
  tx: number;
  tz: number;
  appear: number;
  path: Seg[];
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy = sx, sz = sx) {
  M.compose(P.set(x, y, z), Q, S.set(sx, sy, sz));
  mesh.setMatrixAt(i, M);
}

function commit(mesh: THREE.InstancedMesh) {
  mesh.instanceMatrix.needsUpdate = true;
  mesh.boundingSphere = null;
}

const matte = (opts: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, ...opts });
const flat = () => new THREE.MeshBasicMaterial({ toneMapped: false });

const ease = (t: number) => 1 - (1 - t) ** 3;

/** Every host as a small object on a plate, grouped by what it is and wired back to this computer. */
export class MapModel implements SceneModel {
  readonly group = new THREE.Group();
  layoutChanged = false;

  private palette!: ScenePalette;
  private reading: MapReading = 'network';
  private slots: Slot[] = [];
  private index = new Map<string, number>();
  private box = new THREE.Box3(new THREE.Vector3(-6, 0, -4), new THREE.Vector3(6, 2, 4));

  /** 1 while the map shows devices, 0 while it shows stacks of findings. */
  private bodies = 1;
  private settling = false;

  private selected: string | null = null;
  private hovered: string | null = null;

  // Geometry and materials last as long as the map. Hosts arrive one at a time during a scan, and
  // recreating these for each one would recompile the shaders every time.
  private mats = {
    plate: matte(),
    body: matte({ vertexColors: true }),
    ghost: matte({ vertexColors: true, transparent: true, opacity: 0.32, depthWrite: false }),
    link: flat(),
    path: flat(),
    pad: flat(),
  };
  private plates = this.batch(plateGeometry(PLATE.w, PLATE.h, PLATE.d), this.mats.plate);
  private tiles = this.batch(plateGeometry(0.15, 0.07, 0.15), this.mats.plate, false);
  private blocks = this.batch(plateGeometry(BLOCK.w, BLOCK.h, BLOCK.d), this.mats.plate);
  private links = this.batch(new THREE.BoxGeometry(1, 0.012, 1), this.mats.link, false);
  private pathMesh = this.batch(new THREE.BoxGeometry(1, 0.012, 1), this.mats.path, false);
  private solid = new Map<HostShape, Bodies>();
  private ghosts = new Map<HostShape, Bodies>();
  private tileRefs: Array<{ slot: number; port: number }> = [];
  private blockRefs: Array<{ slot: number; finding: number }> = [];
  private zoneMeshes: THREE.Mesh[] = [];
  private captions = new Map<string, GroundText>();
  private zoneRects: Array<{ x: number; z: number; w: number; d: number; title: string }> = [];
  private linkSegs: Seg[] = [];
  private scanner = { x: 0, z: 0 };
  private captionScale = 1;
  private frame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private hoverFrame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    this.frame = new THREE.Mesh(flatFrame(PLATE.w + 0.42, PLATE.d + 0.42, 0.2, 0.1), flat());
    this.hoverFrame = new THREE.Mesh(flatFrame(PLATE.w + 0.32, PLATE.d + 0.32, 0.16, 0.05), flat());
    for (const { shape } of ZONES) {
      const geo = SHAPES[shape]();
      this.solid.set(shape, { mesh: this.batch(geo, this.mats.body), slots: [] });
      this.ghosts.set(shape, { mesh: this.batch(geo, this.mats.ghost, false), slots: [] });
    }
    for (const f of [this.frame, this.hoverFrame]) {
      f.position.y = 0.03;
      f.visible = false;
      this.group.add(f);
    }
  }

  setPalette(p: ScenePalette) {
    this.palette = p;
    this.frame.material.color.copy(p.accent);
    this.hoverFrame.material.color.copy(p.accent);
    this.mats.link.color.copy(p.link);
    this.mats.path.color.copy(p.accent);
    this.mats.pad.color.copy(p.pad);
    this.captions.forEach((c) => c.dispose());
    this.captions.clear();
    this.rebuild();
  }

  setReading(reading: MapReading) {
    if (this.reading === reading) return;
    this.reading = reading;
    this.settling = true;
    this.paint();
    this.placeAll();
  }

  setHosts(hosts: MapHost[]) {
    const before = new Map(this.slots.map((s) => [s.host.ip, s]));
    const fresh = this.slots.length === 0 && hosts.length > 1;
    this.slots = hosts.map((host) => {
      const old = before.get(host.ip);
      return {
        host,
        x: old?.x ?? NaN,
        z: old?.z ?? NaN,
        tx: 0,
        tz: 0,
        appear: old?.appear ?? (fresh ? 0.4 : 0),
        path: [],
      };
    });
    this.index = new Map(this.slots.map((s, i) => [s.host.ip, i]));
    this.layout();
    this.settling = true;
    this.rebuild();
  }

  setSelected(ip: string | null) {
    this.selected = ip;
    this.placeMarkers();
  }

  setHovered(id: string | null) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.placeMarkers();
  }

  positionOf(ip: string): THREE.Vector3 | null {
    const s = this.slots[this.index.get(ip) ?? -1];
    return s ? new THREE.Vector3(s.tx, 0.6, s.tz) : null;
  }

  bounds() {
    return this.box;
  }

  outline() {
    if (this.slots.length === 0) return boxCorners(this.box);
    const out: THREE.Vector3[] = [];
    for (const z of this.zoneRects) {
      for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) out.push(new THREE.Vector3(z.x + sx * z.w, 0, z.z + sz * z.d));
    }
    for (const s of this.slots) out.push(new THREE.Vector3(s.tx, this.topOf(s.host, true) + 0.3, s.tz));
    for (const sz of [-0.5, 0.5]) out.push(new THREE.Vector3(this.scanner.x - PLATE.w / 2, 0, this.scanner.z + sz * PLATE.d));
    return out;
  }

  // Layout

  private layout() {
    this.zoneRects = [];
    this.linkSegs = [];
    const n = this.slots.length;
    this.layoutChanged = true;
    if (n === 0) {
      this.scanner = { x: 0, z: 0 };
      this.box.set(new THREE.Vector3(-5, 0, -2.5), new THREE.Vector3(5, 1.5, 2.5));
      return;
    }

    const rows = Math.max(1, Math.round(Math.sqrt(n / 4.4)));
    const zones = ZONES.map((z) => ({
      ...z,
      members: this.slots.filter((s) => s.host.shape === z.shape),
    })).filter((z) => z.members.length > 0);

    const cols = zones.map((z) => Math.ceil(z.members.length / rows));
    const widths = cols.map((c) => c * CELL_X + PAD_X * 2);
    const totalW = widths.reduce((a, b) => a + b, 0) + ZONE_GAP * (zones.length - 1);
    // A bigger map is seen from further away, so its captions grow with it.
    this.captionScale = Math.min(2.6, Math.max(1, totalW / 48));
    const depth = PAD_BACK + PLATE.d + (rows - 1) * CELL_Z + (AISLE_Z - PLATE.d / 2) + 0.2 + CAPTION * this.captionScale;
    const back = -(depth + BUS_GAP) / 2;
    const rowZ = (r: number) => back + PAD_BACK + PLATE.d / 2 + r * CELL_Z;
    const busZ = back + depth + BUS_GAP;
    this.scanner = { x: -totalW / 2 - SCANNER_GAP, z: busZ };

    let x = -totalW / 2;
    const trunks: number[] = [];
    zones.forEach((zone, zi) => {
      const w = widths[zi];
      this.zoneRects.push({ x: x + w / 2, z: back + depth / 2, w, d: depth, title: zone.title });
      const trunkX = x + 0.3;
      trunks.push(trunkX);
      const usedRows = Math.ceil(zone.members.length / cols[zi]);
      const firstAisle = rowZ(0) + AISLE_Z;
      this.linkSegs.push({ x0: trunkX, z0: firstAisle, x1: trunkX, z1: busZ });

      zone.members.forEach((slot, i) => {
        const c = i % cols[zi];
        const r = Math.floor(i / cols[zi]);
        slot.tx = x + PAD_X + CELL_X * (c + 0.5) + 0.12;
        slot.tz = rowZ(r);
        if (Number.isNaN(slot.x)) {
          slot.x = slot.tx;
          slot.z = slot.tz;
        }
        const aisle = slot.tz + AISLE_Z;
        const stub = { x0: slot.tx, z0: slot.tz + PLATE.d / 2, x1: slot.tx, z1: aisle };
        this.linkSegs.push(stub);
        slot.path = [
          stub,
          { x0: trunkX, z0: aisle, x1: slot.tx, z1: aisle },
          { x0: trunkX, z0: aisle, x1: trunkX, z1: busZ },
          { x0: trunkX, z0: busZ, x1: this.scanner.x, z1: busZ },
        ];
      });
      for (let r = 0; r < usedRows; r += 1) {
        const inRow = Math.min(cols[zi], zone.members.length - r * cols[zi]);
        const last = zone.members[r * cols[zi] + inRow - 1];
        this.linkSegs.push({ x0: trunkX, z0: last.tz + AISLE_Z, x1: last.tx, z1: last.tz + AISLE_Z });
      }
      x += w + ZONE_GAP;
    });
    this.linkSegs.push({ x0: this.scanner.x, z0: busZ, x1: trunks[trunks.length - 1], z1: busZ });

    const tallest = this.slots.reduce((h, s) => Math.max(h, this.topOf(s.host, true)), 1.8);
    this.box.set(
      new THREE.Vector3(this.scanner.x - PLATE.w / 2, 0, back),
      new THREE.Vector3(totalW / 2, tallest + 0.5, this.scanner.z + PLATE.d / 2),
    );
  }

  private stackHeight(h: MapHost) {
    return h.findings.length * (BLOCK.h + BLOCK.gap);
  }

  private topOf(h: MapHost, either = false) {
    const body = PLATE.h + SHAPE_HEIGHT[h.shape];
    const stack = PLATE.h + this.stackHeight(h);
    if (either) return Math.max(body, stack);
    return this.reading === 'findings' ? stack : body;
  }

  // Meshes

  private batch(geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true, capacity = 16): Batch {
    const m = new THREE.InstancedMesh(geo, mat, capacity);
    m.count = 0;
    m.castShadow = m.receiveShadow = shadow;
    this.group.add(m);
    return m;
  }

  /** Sets how many instances to draw, moving to a larger buffer only when the current one is full. */
  private sized(m: Batch, n: number): Batch {
    let out = m;
    if (n > m.instanceMatrix.count) {
      out = this.batch(m.geometry, m.material, m.castShadow, Math.ceil(n * 1.6));
      m.removeFromParent();
      m.dispose();
    }
    out.count = n;
    return out;
  }

  private rebuild() {
    if (!this.palette) return;

    this.zoneRects.forEach((z, i) => {
      let pad = this.zoneMeshes[i];
      if (!pad) {
        pad = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.pad);
        this.zoneMeshes[i] = pad;
        this.group.add(pad);
      }
      const size = `${z.w}x${z.d}`;
      if (pad.name !== size) {
        pad.geometry.dispose();
        pad.geometry = flatRect(z.w, z.d, 0.28);
        pad.name = size;
      }
      pad.position.set(z.x, 0.004, z.z);
    });
    this.zoneMeshes.forEach((pad, i) => (pad.visible = i < this.zoneRects.length));

    this.captions.forEach((c) => (c.mesh.visible = false));
    for (const z of this.zoneRects) {
      let cap = this.captions.get(z.title);
      if (!cap) {
        cap = new GroundText(z.title, 0.62, this.palette.ink);
        this.captions.set(z.title, cap);
        this.group.add(cap.mesh);
      }
      const k = this.captionScale;
      cap.mesh.visible = true;
      cap.mesh.scale.setScalar(k);
      cap.mesh.position.x = z.x - z.w / 2 + 0.62 + (cap.width * k) / 2;
      cap.mesh.position.z = z.z + z.d / 2 - (CAPTION * k) / 2 - 0.02;
    }

    // The last plate, and the last workstation, belong to this computer.
    this.plates = this.sized(this.plates, this.slots.length + 1);
    for (const { shape } of ZONES) {
      for (const [set, ghost] of [
        [this.solid, false],
        [this.ghosts, true],
      ] as const) {
        const e = set.get(shape)!;
        e.slots = this.slots.flatMap(({ host }, i) => (host.shape === shape && host.ghost === ghost ? [i] : []));
        e.mesh = this.sized(e.mesh, e.slots.length + (shape === 'workstation' && !ghost ? 1 : 0));
      }
    }

    this.tileRefs = [];
    this.blockRefs = [];
    this.slots.forEach((s, slot) => {
      s.host.ports.slice(0, MAX_TILES).forEach((_, port) => this.tileRefs.push({ slot, port }));
      s.host.findings.forEach((_, finding) => this.blockRefs.push({ slot, finding }));
    });
    this.tiles = this.sized(this.tiles, this.tileRefs.length);
    this.blocks = this.sized(this.blocks, this.blockRefs.length);

    this.links = this.sized(this.links, this.linkSegs.length);
    this.linkSegs.forEach((s, i) => this.placeSeg(this.links, i, s, 0.055, 0.012));
    commit(this.links);
    this.pathMesh = this.sized(this.pathMesh, 4);

    this.paint();
    this.placeAll();
  }

  private placeSeg(mesh: THREE.InstancedMesh, i: number, s: Seg, w: number, y: number) {
    const dx = Math.abs(s.x1 - s.x0);
    const dz = Math.abs(s.z1 - s.z0);
    place(mesh, i, (s.x0 + s.x1) / 2, y, (s.z0 + s.z1) / 2, dx + w, 1, dz + w);
  }

  /** Colours only: nothing moves. */
  private paint() {
    const p = this.palette;
    if (!p) return;
    const faded = p.object.clone().lerp(p.pad, 0.55);

    this.slots.forEach(({ host }, i) => {
      let c = p.plate;
      if (this.reading === 'network' && !host.ghost) {
        c = host.risk === 'high' ? p.critical : host.risk === 'elevated' ? p.medium : p.plate;
      } else if (this.reading === 'changes' && host.change) {
        c = p[host.change];
      }
      this.plates.setColorAt(i, c);
    });
    this.plates.setColorAt(this.slots.length, p.accent);

    for (const [shape, { mesh, slots }] of this.solid) {
      slots.forEach((slot, i) => {
        const dim = this.reading === 'changes' && !this.slots[slot].host.change;
        mesh.setColorAt(i, dim ? faded : p.object);
      });
      if (shape === 'workstation') mesh.setColorAt(slots.length, p.object);
    }
    for (const { mesh, slots } of this.ghosts.values()) slots.forEach((_, i) => mesh.setColorAt(i, p.object));

    this.tileRefs.forEach(({ slot, port }, i) => {
      const sev = this.slots[slot].host.ports[port].severity;
      const show = this.reading !== 'changes' && sev;
      this.tiles.setColorAt(i, show ? severityColor(p, sev) : p.tile);
    });
    this.blockRefs.forEach(({ slot, finding }, i) => {
      this.blocks.setColorAt(i, severityColor(p, this.slots[slot].host.findings[finding].severity));
    });

    for (const m of this.lit()) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private lit(): THREE.InstancedMesh[] {
    return [
      this.plates,
      this.tiles,
      this.blocks,
      ...[...this.solid.values(), ...this.ghosts.values()].map((s) => s.mesh),
    ];
  }

  /** Positions only. Cheap enough to run every frame of a transition. */
  private placeAll() {
    const n = this.slots.length;
    const bodies = ease(this.bodies);
    const stacks = ease(1 - this.bodies);

    this.slots.forEach((s, i) => place(this.plates, i, s.x, 0.005, s.z, ease(s.appear)));
    place(this.plates, n, this.scanner.x, 0.005, this.scanner.z, 1);
    commit(this.plates);

    for (const set of [this.solid, this.ghosts]) {
      for (const [shape, { mesh, slots }] of set) {
        slots.forEach((slot, i) => {
          const s = this.slots[slot];
          const k = Math.max(0.0001, ease(s.appear) * bodies);
          place(mesh, i, s.x, PLATE.h, s.z, Math.min(1, k * 1.4), k, Math.min(1, k * 1.4));
        });
        if (set === this.solid && shape === 'workstation') {
          place(mesh, slots.length, this.scanner.x, PLATE.h, this.scanner.z, 1);
        }
        commit(mesh);
      }
    }

    this.tileRefs.forEach(({ slot, port }, i) => {
      const s = this.slots[slot];
      place(this.tiles, i, s.x - PLATE.w / 2 + 0.13 + port * 0.224, 0.005, s.z + PORT_Z, ease(s.appear));
    });
    commit(this.tiles);

    this.blocks.visible = stacks > 0.001;
    this.blockRefs.forEach(({ slot, finding }, i) => {
      const s = this.slots[slot];
      const y = PLATE.h + 0.02 + finding * (BLOCK.h + BLOCK.gap) * stacks;
      place(this.blocks, i, s.x, y, s.z, 1, Math.max(0.0001, stacks), 1);
    });
    commit(this.blocks);
    this.placeMarkers();
  }

  private placeMarkers() {
    const put = (mesh: THREE.Mesh, ip: string | null) => {
      const s = ip ? this.slots[this.index.get(ip) ?? -1] : undefined;
      mesh.visible = !!s;
      if (s) mesh.position.set(s.x, 0.03, s.z);
    };
    put(this.frame, this.selected);
    put(this.hoverFrame, this.hovered === this.selected ? null : this.hovered);

    const sel = this.selected ? this.slots[this.index.get(this.selected) ?? -1] : undefined;
    this.pathMesh.visible = !!sel && !sel.host.ghost;
    if (sel) {
      sel.path.forEach((seg, i) => this.placeSeg(this.pathMesh, i, seg, 0.1, 0.02));
      commit(this.pathMesh);
    }
  }

  update(dt: number): boolean {
    if (!this.settling) return false;
    const k = 1 - Math.exp(-dt * 11);
    let moving = false;

    const goal = this.reading === 'findings' ? 0 : 1;
    if (this.bodies !== goal) {
      const step = dt / 0.42;
      this.bodies = goal > this.bodies ? Math.min(goal, this.bodies + step) : Math.max(goal, this.bodies - step);
      moving = true;
    }
    for (const s of this.slots) {
      if (s.appear < 1) {
        s.appear = Math.min(1, s.appear + dt / 0.38);
        moving = true;
      }
      if (Math.abs(s.tx - s.x) + Math.abs(s.tz - s.z) > 0.004) {
        s.x += (s.tx - s.x) * k;
        s.z += (s.tz - s.z) * k;
        moving = true;
      } else {
        s.x = s.tx;
        s.z = s.tz;
      }
    }
    this.placeAll();
    this.settling = moving;
    return moving;
  }

  // Reading back

  pick(ray: THREE.Raycaster): Pick | null {
    const targets = this.lit().filter((m) => m.visible && m.count > 0);
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit || hit.instanceId === undefined) return null;
    const i = hit.instanceId;

    if (hit.object === this.tiles) {
      const { slot, port } = this.tileRefs[i];
      const { host } = this.slots[slot];
      const p = host.ports[port];
      return { kind: 'port', id: host.ip, title: p.title, lines: [p.detail, `On ${host.name}`].filter(Boolean) };
    }
    if (hit.object === this.blocks) {
      const { slot, finding } = this.blockRefs[i];
      const { host } = this.slots[slot];
      const f = host.findings[finding];
      return { kind: 'finding', id: host.ip, title: f.title, lines: [f.detail, `On ${host.name}`] };
    }

    let slot = -1;
    if (hit.object === this.plates) slot = i;
    else {
      for (const set of [this.solid, this.ghosts]) {
        for (const e of set.values()) if (e.mesh === hit.object) slot = e.slots[i] ?? -1;
      }
    }
    const s = this.slots[slot];
    return s ? { kind: 'host', id: s.host.ip, title: s.host.name, lines: s.host.summary } : null;
  }

  labels(plan: boolean): LabelSpec[] {
    const out: LabelSpec[] = this.slots.map(({ host, x, z }) => {
      const selected = host.ip === this.selected;
      const active = selected || host.ip === this.hovered;
      const bare = plan || (this.reading === 'findings' && host.findings.length === 0);
      const sub = this.reading === 'changes' && host.change ? CHANGE_LABEL[host.change] : undefined;
      const weight = this.reading === 'changes' && host.change ? 200 : 0;
      return {
        id: host.ip,
        text: host.name,
        sub,
        selected,
        // With nothing standing on the plate, the name goes behind it instead of across it.
        pos: bare ? new THREE.Vector3(x, 0.1, z - PLATE.d / 2) : new THREE.Vector3(x, this.topOf(host) + 0.3, z),
        priority: (active ? 1000 : 0) + weight + host.riskScore,
        spacing: active || weight > 0 ? 0 : host.risk === 'high' ? 14 : host.risk === 'elevated' ? 34 : 50,
      };
    });
    out.push({
      id: '',
      text: 'This computer',
      pos: plan
        ? new THREE.Vector3(this.scanner.x, 0.1, this.scanner.z - PLATE.d / 2)
        : new THREE.Vector3(this.scanner.x, PLATE.h + SHAPE_HEIGHT.workstation + 0.3, this.scanner.z),
      priority: 500,
    });
    return out;
  }
}
