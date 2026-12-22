import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Positions a part and bakes a grey multiplier into it, so one instanced mesh can have dark details. */
function part(geo: THREE.BufferGeometry, shade: number, x: number, y: number, z: number, tilt = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  if (tilt) g.rotateX(tilt);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(shade), 3));
  return g;
}

const box = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, r);

const merge = (parts: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
};

export type HostShape = 'router' | 'server' | 'database' | 'workstation';

export const SHAPE_HEIGHT: Record<HostShape, number> = {
  router: 0.42,
  server: 1.7,
  database: 1.36,
  workstation: 1.24,
};

/** Every shape sits on y = 0 and faces +z. */
export const SHAPES: Record<HostShape, () => THREE.BufferGeometry> = {
  router: () => {
    const parts = [part(box(1.7, 0.42, 1.0, 0.06), 1, 0, 0.21, 0)];
    for (let i = 0; i < 7; i += 1) {
      parts.push(part(new THREE.BoxGeometry(0.13, 0.12, 0.02), 0.12, -0.6 + i * 0.2, 0.2, 0.5));
    }
    return merge(parts);
  },
  server: () => {
    const parts = [part(box(1.0, 1.7, 1.05, 0.05), 1, 0, 0.85, 0)];
    for (let i = 0; i < 5; i += 1) {
      parts.push(part(new THREE.BoxGeometry(0.76, 0.045, 0.02), 0.14, 0, 0.32 + i * 0.27, 0.525));
    }
    return merge(parts);
  },
  database: () => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i += 1) {
      parts.push(part(new THREE.CylinderGeometry(0.62, 0.62, 0.4, 40), 1, 0, 0.2 + i * 0.48, 0));
      if (i < 2) parts.push(part(new THREE.CylinderGeometry(0.54, 0.54, 0.08, 40), 0.3, 0, 0.44 + i * 0.48, 0));
    }
    return merge(parts);
  },
  workstation: () =>
    merge([
      part(box(1.45, 0.92, 0.09, 0.04), 1, 0, 0.78, -0.05, -0.08),
      part(new THREE.BoxGeometry(1.31, 0.78, 0.02), 0.2, 0, 0.78, 0.005, -0.08),
      part(new THREE.BoxGeometry(0.16, 0.34, 0.08), 0.8, 0, 0.2, -0.08),
      part(box(0.62, 0.05, 0.44, 0.02), 1, 0, 0.025, 0),
    ]),
};

export const plateGeometry = (w: number, h: number, d: number) => {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(0.05, h / 2));
  g.translate(0, h / 2, 0);
  return g;
};

export function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const x = -w / 2;
  const y = -d / 2;
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r);
  s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d);
  s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Flat rounded rectangle lying on the ground. */
export function flatRect(w: number, d: number, r: number): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(roundedRect(w, d, r), 8).rotateX(-Math.PI / 2);
}

/** Flat outline used to mark the selected or hovered host. */
export function flatFrame(w: number, d: number, r: number, t: number): THREE.BufferGeometry {
  const s = roundedRect(w, d, r);
  s.holes.push(new THREE.Path(roundedRect(w - t * 2, d - t * 2, Math.max(0.01, r - t)).getPoints(8)));
  return new THREE.ShapeGeometry(s, 8).rotateX(-Math.PI / 2);
}

/** Lettering that lies on the ground, like the captions on an architect's model. */
export class GroundText {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly width: number;

  constructor(text: string, height: number, ink: string, weight = 600) {
    const px = 96;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const font = `${weight} ${px * 0.72}px "Segoe UI Variable Display", "Segoe UI", sans-serif`;
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 8;
    canvas.height = px;
    ctx.font = font;
    ctx.fillStyle = ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 4, px / 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.width = (canvas.width / canvas.height) * height;
    const geo = new THREE.PlaneGeometry(this.width, height).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.mesh.position.y = 0.012;
    this.mesh.renderOrder = 2;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}

export function disposeMesh(m: THREE.Mesh | THREE.InstancedMesh | null) {
  if (!m) return;
  m.removeFromParent();
  m.geometry.dispose();
  for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
  if (m instanceof THREE.InstancedMesh) m.dispose();
}
