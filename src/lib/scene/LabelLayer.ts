import * as THREE from 'three';
import type { LabelSpec } from './model';

interface Node {
  el: HTMLDivElement;
  key: string;
  w: number;
  h: number;
}

interface Rect {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Offsets to try, in order: fractions of the label's width across, pixels up. */
const PLACES = [
  [0, 0],
  [0, 7],
  [0, 14],
  [0.4, 0],
  [-0.4, 0],
  [0.4, 12],
  [-0.4, 12],
];

/**
 * Map lettering as real text over the canvas. Runs outside Svelte because positions change every
 * frame while the camera moves. Where labels would overlap, the less important one moves up
 * a little, or is hidden if there is still no room.
 */
export class LabelLayer {
  private nodes = new Map<string, Node>();
  private axisNodes: HTMLDivElement[] = [];
  private rects: Rect[] = [];
  private v = new THREE.Vector3();

  private ruler = document.createElement('canvas').getContext('2d')!;
  private family: string;

  constructor(private host: HTMLElement) {
    this.family = getComputedStyle(host).fontFamily;
  }

  update(
    specs: LabelSpec[],
    axis: Array<{ text: string; pos: THREE.Vector3 }>,
    camera: THREE.Camera,
    w: number,
    h: number,
    show: boolean,
  ) {
    this.updateAxis(axis, camera, w, h);
    this.rects = [];
    const live = new Set<string>();
    const order = show ? [...specs].sort((a, b) => b.priority - a.priority) : specs.filter((s) => s.priority >= 1000);

    for (const s of order) {
      const node = this.node(s);
      live.add(s.id);
      this.v.copy(s.pos).project(camera);
      const x = Math.round((this.v.x * 0.5 + 0.5) * w);
      const y = Math.round((-this.v.y * 0.5 + 0.5) * h);
      const r = this.v.z < 1 ? this.findRoom(s.id, x, y, node, w, h) : null;
      node.el.style.visibility = r ? 'visible' : 'hidden';
      if (!r) continue;
      this.rects.push(r);
      node.el.style.transform = `translate(${r.x0 + 1}px, ${r.y1 - node.h}px)`;
    }
    for (const [id, n] of this.nodes) {
      if (live.has(id)) continue;
      n.el.remove();
      this.nodes.delete(id);
    }
  }

  /** A crowded label may rise by about a line, or slide sideways, before it is dropped. */
  private findRoom(id: string, x: number, y: number, n: Node, w: number, h: number): Rect | null {
    for (const [slide, lift] of PLACES) {
      const x0 = Math.round(x - n.w / 2 + slide * n.w);
      const r: Rect = { id, x0: x0 - 1, x1: x0 + n.w + 1, y0: y - lift - n.h, y1: y - lift };
      if (r.x0 < 0 || r.x1 > w || r.y0 < 0 || r.y1 > h) continue;
      if (!this.rects.some((o) => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0)) return r;
    }
    return null;
  }

  private node(s: LabelSpec): Node {
    const key = `${s.text}|${s.sub ?? ''}|${s.selected ? 1 : 0}`;
    let n = this.nodes.get(s.id);
    if (n?.key === key) return n;
    if (!n) {
      const el = document.createElement('div');
      this.host.append(el);
      n = { el, key, w: 0, h: 0 };
      this.nodes.set(s.id, n);
    }
    n.key = key;
    n.el.className = s.selected ? 'map-label selected' : 'map-label';
    const main = document.createElement('span');
    main.textContent = s.text;
    n.el.replaceChildren(main);
    if (s.sub) {
      const sub = document.createElement('small');
      sub.textContent = s.sub;
      n.el.append(sub);
    }
    const pad = s.selected ? 12 : 0;
    n.w = Math.ceil(Math.max(this.textWidth(s.text, 600, 12), s.sub ? this.textWidth(s.sub, 400, 11) : 0)) + pad;
    n.h = (s.sub ? 28 : 15) + pad / 3;
    n.el.style.width = `${n.w}px`;
    return n;
  }

  /** Measured off the page: reading sizes from it would force a full layout for every label. */
  private textWidth(text: string, weight: number, size: number) {
    this.ruler.font = `${weight} ${size}px ${this.family}`;
    return this.ruler.measureText(text).width;
  }

  private updateAxis(axis: Array<{ text: string; pos: THREE.Vector3 }>, camera: THREE.Camera, w: number, h: number) {
    while (this.axisNodes.length > axis.length) this.axisNodes.pop()!.remove();
    axis.forEach((a, i) => {
      let el = this.axisNodes[i];
      if (!el) {
        el = document.createElement('div');
        el.className = 'map-axis';
        this.host.append(el);
        this.axisNodes[i] = el;
      }
      if (el.textContent !== a.text) el.textContent = a.text;
      this.v.copy(a.pos).project(camera);
      const x = Math.round((this.v.x * 0.5 + 0.5) * w);
      const y = Math.round((-this.v.y * 0.5 + 0.5) * h);
      el.style.transform = `translate(${x}px, ${y}px) translate(-100%, -50%)`;
    });
  }

  hit(x: number, y: number): string | null {
    return this.rects.find((r) => r.id && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)?.id ?? null;
  }

  dispose() {
    this.host.replaceChildren();
    this.nodes.clear();
  }
}
