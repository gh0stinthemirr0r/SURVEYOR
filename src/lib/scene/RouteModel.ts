import * as THREE from 'three';
import type { HopInfo, RouteInfo } from '../types';
import { disposeMesh, flatFrame, flatRect, GroundText, plateGeometry } from './geometry';
import { boxCorners, type LabelSpec, type Pick, type SceneModel } from './model';
import type { ScenePalette } from './palette';

const MAX_H = 5;
/** Current height of a column that may still be growing. */
const risen = (h: { h: number; grow: number }) => h.h * (1 - (1 - h.grow) ** 3);
const PLATE_H = 0.12;
const COL_W = 0.78;
const PLATE_D = 1.7;

/** Round-number steps for a 0..max axis. */
export function niceTicks(max: number, count = 4): number[] {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

interface Hop {
  info: HopInfo;
  x: number;
  h: number;
  grow: number;
  plate: THREE.Mesh;
  column: THREE.Mesh | null;
}

/** The path as a row of columns whose height is round-trip time, read against a scale behind them. */
export class RouteModel implements SceneModel {
  readonly group = new THREE.Group();
  layoutChanged = false;

  private palette!: ScenePalette;
  private route: RouteInfo | null = null;
  private hops: Hop[] = [];
  private extras: THREE.Mesh[] = [];
  private texts: GroundText[] = [];
  private selected: number | null = null;
  private hovered: string | null = null;
  private frame: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private box = new THREE.Box3(new THREE.Vector3(-6, 0, -2), new THREE.Vector3(6, 3, 2));
  private settling = false;

  setPalette(p: ScenePalette) {
    this.palette = p;
    this.rebuild();
  }

  setRoute(route: RouteInfo | null) {
    this.route = route;
    this.rebuild();
  }

  setSelected(hop: number | null) {
    this.selected = hop;
    this.placeFrame();
  }

  setHovered(id: string | null) {
    this.hovered = id;
  }

  bounds() {
    return this.box;
  }

  outline() {
    return boxCorners(this.box);
  }

  private rebuild() {
    if (!this.palette) return;
    const p = this.palette;
    const grown = new Map(this.hops.map((h) => [h.info.hopNumber, h.grow]));
    for (const h of this.hops) {
      disposeMesh(h.plate);
      disposeMesh(h.column);
    }
    this.extras.forEach(disposeMesh);
    this.texts.forEach((t) => t.dispose());
    disposeMesh(this.frame);
    this.hops = [];
    this.extras = [];
    this.texts = [];
    this.frame = null;

    const list = this.route?.hops ?? [];
    const slots = Math.max(list.length + 1, 8);
    const pitch = Math.max(1.25, Math.min(2.5, 34 / slots));
    const width = slots * pitch;
    const x0 = -width / 2 + pitch / 2;
    const peak = Math.max(1, ...list.map((h) => h.avgRttMs ?? 0));
    const ticks = niceTicks(peak, 3);
    const top = ticks[ticks.length - 1];
    const y = (v: number) => PLATE_H + (v / top) * MAX_H;

    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      this.group.add(m);
      return m;
    };
    const flat = (color: THREE.Color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const matte = (color: THREE.Color, opts: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...opts });
    const extra = (m: THREE.Mesh) => {
      this.extras.push(m);
      return m;
    };

    const padD = PLATE_D + 1.9;
    const padZ = 0.42;
    extra(mesh(flatRect(width + 0.7, padD, 0.28), flat(p.pad), false)).position.set(0, 0.004, padZ);

    // Scale: hairlines standing behind the columns.
    const backZ = -PLATE_D / 2 - 0.35;
    if (list.length > 0) {
      for (const t of ticks) {
        const line = extra(mesh(new THREE.BoxGeometry(width + 0.5, 0.018, 0.018), flat(p.link), false));
        line.position.set(0, y(t), backZ);
      }
    }

    // Path along the ground, through the plates.
    if (list.length > 0) {
      const run = extra(mesh(new THREE.BoxGeometry(list.length * pitch, 0.012, 0.06), flat(p.link), false));
      run.position.set(x0 + (list.length * pitch) / 2, 0.012, 0);
    }

    const plateW = Math.min(1.7, pitch - 0.3);
    const colW = Math.min(COL_W, plateW - 0.3);
    const caption = (text: string, x: number) => {
      const t = new GroundText(text, 0.56, p.ink);
      t.mesh.position.x = x;
      t.mesh.position.z = PLATE_D / 2 + 0.55;
      this.texts.push(t);
      this.group.add(t.mesh);
    };

    const origin = extra(mesh(plateGeometry(plateW, PLATE_H, PLATE_D), matte(p.accent)));
    origin.position.set(x0, 0.005, 0);

    list.forEach((info, i) => {
      const x = x0 + (i + 1) * pitch;
      const lossy = !info.timedOut && info.packetLossPct > 0;
      const plateMat = info.timedOut
        ? matte(p.plate, { transparent: true, opacity: 0.4 })
        : matte(info.isDestination ? p.accent : p.plate);
      const plate = mesh(plateGeometry(plateW, PLATE_H, PLATE_D), plateMat, !info.timedOut);
      plate.position.set(x, 0.005, 0);

      let column: THREE.Mesh | null = null;
      const h = info.avgRttMs === null ? 0 : Math.max(0.05, (info.avgRttMs / top) * MAX_H);
      if (info.avgRttMs !== null) {
        const geo = plateGeometry(colW, 1, colW);
        column = mesh(geo, matte(lossy ? p.medium : p.object));
        column.position.set(x, PLATE_H, 0);
      }
      caption(String(info.hopNumber), x);
      this.hops.push({ info, x, h, grow: grown.get(info.hopNumber) ?? 0, plate, column });
    });

    this.frame = mesh(flatFrame(plateW + 0.34, PLATE_D + 0.34, 0.18, 0.09), flat(p.accent), false) as NonNullable<typeof this.frame>;
    this.placeFrame();

    this.box.set(
      new THREE.Vector3(-width / 2 - 0.3, 0, padZ - padD / 2),
      new THREE.Vector3(width / 2 + 0.3, list.length ? MAX_H + 0.7 : 1.6, padZ + padD / 2),
    );
    this.scale = list.length ? ticks.map((t) => ({ t, pos: new THREE.Vector3(-width / 2 - 0.45, y(t), backZ) })) : [];
    this.originX = x0;
    this.layoutChanged = true;
    this.settling = true;
    this.placeColumns();
  }

  private scale: Array<{ t: number; pos: THREE.Vector3 }> = [];
  private originX = 0;

  private placeColumns() {
    for (const h of this.hops) {
      if (h.column) h.column.scale.y = Math.max(0.001, risen(h));
    }
  }

  private placeFrame() {
    if (!this.frame) return;
    const h = this.hops.find((x) => x.info.hopNumber === this.selected);
    this.frame.visible = !!h;
    if (h) this.frame.position.set(h.x, 0.03, 0);
  }

  update(dt: number): boolean {
    if (!this.settling) return false;
    let moving = false;
    for (const h of this.hops) {
      if (h.grow < 1) {
        h.grow = Math.min(1, h.grow + dt / 0.45);
        moving = true;
      }
    }
    this.placeColumns();
    this.settling = moving;
    return moving;
  }

  pick(ray: THREE.Raycaster): Pick | null {
    const meshes = this.hops.flatMap((h) => (h.column ? [h.plate, h.column] : [h.plate]));
    const hit = ray.intersectObjects(meshes, false)[0];
    const hop = hit && this.hops.find((h) => h.plate === hit.object || h.column === hit.object);
    if (!hop) return null;
    const { info } = hop;
    const lines =
      info.avgRttMs === null
        ? ['No reply']
        : [
            `${info.avgRttMs.toFixed(1)} ms average`,
            ...(info.packetLossPct > 0 ? [`${info.packetLossPct.toFixed(0)}% of probes lost`] : []),
          ];
    return {
      kind: 'hop',
      id: String(info.hopNumber),
      title: `Hop ${info.hopNumber}: ${info.hostname ?? info.ip ?? 'unknown'}`,
      lines,
    };
  }

  labels(plan: boolean): LabelSpec[] {
    if (this.hops.length === 0) return [];
    const out: LabelSpec[] = this.hops.map((hop) => {
      const { info, x } = hop;
      const id = String(info.hopNumber);
      const selected = info.hopNumber === this.selected;
      return {
        id,
        text: info.avgRttMs === null ? 'No reply' : `${info.avgRttMs.toFixed(1)} ms`,
        sub: info.hostname?.split('.')[0] ?? info.ip ?? undefined,
        selected,
        pos:
          plan || info.avgRttMs === null
            ? new THREE.Vector3(x, 0.1, -PLATE_D / 2)
            : new THREE.Vector3(x, PLATE_H + risen(hop) + 0.22, 0),
        priority: (selected || id === this.hovered ? 1000 : 0) + (info.isDestination ? 100 : 0) + (info.avgRttMs ?? 0),
      };
    });
    out.push({
      id: '',
      text: 'This computer',
      pos: new THREE.Vector3(this.originX, 0.1, -PLATE_D / 2),
      priority: 900,
    });
    return out;
  }

  /** Axis values, drawn quieter than labels and never dropped for overlap. */
  axis(): Array<{ text: string; pos: THREE.Vector3 }> {
    return this.scale.map(({ t, pos }) => ({ text: `${t} ms`, pos }));
  }
}
