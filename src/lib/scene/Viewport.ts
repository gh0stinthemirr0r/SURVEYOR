import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LabelLayer } from './LabelLayer';
import { HOST_PITCH, MapModel } from './MapModel';
import type { Pick, SceneModel } from './model';
import { readPalette } from './palette';
import { RouteModel } from './RouteModel';

export type ModelName = 'map' | 'route';

export interface Hover extends Pick {
  x: number;
  y: number;
}

export interface ViewportCallbacks {
  onSelect(model: ModelName, id: string | null): void;
  onHover(hover: Hover | null): void;
}

/** A long lens: close to isometric, so hosts at the back and front read at the same size. */
const FOV = 11;
const FLIGHT_MS = 460;

/** Standing in front of the model, slightly to one side. */
const HOME: Record<ModelName, { theta: number; phi: number }> = {
  map: { theta: 0.26, phi: 0.9 },
  route: { theta: 0.16, phi: 1.12 },
};
const PLAN = { theta: 0, phi: 0.0015 };

interface Pose {
  target: THREE.Vector3;
  theta: number;
  phi: number;
  radius: number;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Owns the renderer, camera, picking and labels. Draws only when something changed, so an idle
 * window costs nothing.
 */
export class Viewport {
  readonly map = new MapModel();
  readonly route = new RouteModel();

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 2, 3000);
  private controls: OrbitControls;
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private sky = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private shadowCatcher: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  private labels: LabelLayer;
  private ray = new THREE.Raycaster();
  private observer: ResizeObserver;

  private name: ModelName = 'map';
  private planView = false;
  private showLabels = true;
  private autoFit = true;
  private flight: { from: Pose; to: Pose; start: number } | null = null;
  private raf = 0;
  /** Time of the previous frame, or 0 when drawing had stopped. */
  private last = 0;
  private w = 0;
  private h = 0;

  private pointer: { x: number; y: number } | null = null;
  private pointerMoved = false;
  private dragging = false;
  private down = { x: 0, y: 0 };
  private hoverId = '';

  constructor(
    private host: HTMLElement,
    labelHost: HTMLElement,
    private cb: ViewportCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    host.append(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 5;
    this.scene.add(this.sun, this.sun.target, this.sky);

    this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ transparent: true }));
    this.shadowCatcher.rotation.x = -Math.PI / 2;
    this.shadowCatcher.position.y = 0.008;
    this.shadowCatcher.receiveShadow = true;
    this.shadowCatcher.renderOrder = 1;
    this.scene.add(this.shadowCatcher, this.map.group, this.route.group);
    this.route.group.visible = false;

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxPolarAngle = 1.45;
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', this.request);
    this.controls.addEventListener('start', this.onControlStart);
    this.controls.addEventListener('end', this.onControlEnd);

    this.labels = new LabelLayer(labelHost);
    this.refreshTheme();

    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerleave', this.onLeave);
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('wheel', () => (this.autoFit = false), { passive: true });

    this.observer = new ResizeObserver(this.onResize);
    this.observer.observe(host);
  }

  // Public controls

  show(name: ModelName) {
    if (this.name === name) return;
    this.name = name;
    this.map.group.visible = name === 'map';
    this.route.group.visible = name === 'route';
    this.clearHover();
    this.autoFit = true;
    this.fit(false);
    this.redraw();
  }

  setLabels(on: boolean) {
    this.showLabels = on;
    this.request();
  }

  setPlanView(on: boolean) {
    if (this.planView === on) return;
    this.planView = on;
    this.setShadow();
    this.autoFit = true;
    this.fit(true);
  }

  resetView() {
    this.autoFit = true;
    this.fit(true);
  }

  /** Pans just far enough to show a host that is off screen or hidden at the edge. */
  reveal(ip: string) {
    const pos = this.map.positionOf(ip);
    if (!pos || this.name !== 'map' || this.w === 0) return;
    const ndc = pos.clone().project(this.camera);
    if (Math.abs(ndc.x) < 0.85 && Math.abs(ndc.y) < 0.75) return;
    const pose = this.pose();
    this.autoFit = false;
    this.fly({ ...pose, target: pos.setY(pose.target.y) }, true);
  }

  refreshTheme() {
    const p = readPalette();
    const dark = document.documentElement.dataset.theme === 'dark';
    this.scene.background = p.ground;
    // Balanced so a surface facing up shows its colour unchanged and matches the legend.
    this.scene.environmentIntensity = dark ? 0.28 : 0.3;
    this.sun.intensity = dark ? 1.9 : 1.85;
    this.sky.intensity = dark ? 0.6 : 0.7;
    this.sky.groundColor.copy(p.ground);
    this.setShadow();
    this.map.setPalette(p);
    this.route.setPalette(p);
    this.redraw();
  }

  /** Fainter from above, where shadows would otherwise cover the names. */
  private setShadow() {
    const dark = document.documentElement.dataset.theme === 'dark';
    this.shadowCatcher.material.opacity = (dark ? 0.42 : 0.17) * (this.planView ? 0.45 : 1);
  }

  /** Call after changing a model's data. */
  redraw() {
    this.renderer.shadowMap.needsUpdate = true;
    this.request();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.controls.dispose();
    this.labels.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // Camera

  private get model(): SceneModel {
    return this.name === 'map' ? this.map : this.route;
  }

  private pose(): Pose {
    const s = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    return { target: this.controls.target.clone(), theta: s.theta, phi: s.phi, radius: s.radius };
  }

  private setPose(p: Pose) {
    this.controls.target.copy(p.target);
    this.camera.position.setFromSphericalCoords(p.radius, Math.max(PLAN.phi, p.phi), p.theta).add(p.target);
    this.camera.lookAt(p.target);
    this.camera.updateMatrixWorld();
  }

  private fly(to: Pose, animate: boolean) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || still) {
      this.flight = null;
      this.setPose(to);
      this.controls.update();
    } else {
      this.flight = { from: this.pose(), to, start: performance.now() };
    }
    this.request();
  }

  /** Smallest distance that keeps the whole model in frame, then centres it. */
  private fit(animate: boolean) {
    if (this.w === 0 || this.h === 0) return;
    const { theta, phi } = this.planView ? PLAN : HOME[this.name];
    const b = this.model.bounds();
    const points = this.model.outline();

    const cam = new THREE.PerspectiveCamera(FOV, this.w / this.h);
    const back = new THREE.Vector3().setFromSphericalCoords(1, Math.max(PLAN.phi, phi), theta);
    cam.position.copy(back);
    cam.lookAt(0, 0, 0);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);

    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    // Leave room for the top row of labels, and for the legend that sits over the canvas.
    const usableH = Math.max(0.5, 1 - 84 / this.h);
    const usableW = Math.max(0.5, 1 - 72 / this.w);
    const tv = tanV * usableH;
    const th = tanV * cam.aspect * usableW;

    const target = b.getCenter(new THREE.Vector3());
    let radius = 1;
    for (let pass = 0; pass < 6; pass += 1) {
      radius = 1;
      const rel = points.map((c) => {
        const d = c.clone().sub(target);
        return { x: d.dot(right), y: d.dot(up), z: d.dot(back) };
      });
      for (const r of rel) radius = Math.max(radius, Math.abs(r.x) / th + r.z, Math.abs(r.y) / tv + r.z);
      const xs = rel.map((r) => r.x / (radius - r.z));
      const ys = rel.map((r) => r.y / (radius - r.z));
      target
        .addScaledVector(right, ((Math.max(...xs) + Math.min(...xs)) / 2) * radius)
        .addScaledVector(up, ((Math.max(...ys) + Math.min(...ys)) / 2) * radius);
    }
    radius = Math.max(radius, 44);
    this.controls.minDistance = 16;
    this.controls.maxDistance = radius * 2.2;
    this.aimSun(b);
    this.fly({ target, theta, phi, radius }, animate);
  }

  private aimSun(b: THREE.Box3) {
    const c = b.getCenter(new THREE.Vector3());
    const r = b.getSize(new THREE.Vector3()).length() / 2 + 2;
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).add(new THREE.Vector3(-0.55, 1.25, 0.62).normalize().multiplyScalar(r * 2));
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 0.5;
    cam.far = r * 4;
    cam.updateProjectionMatrix();
    this.shadowCatcher.scale.setScalar(r * 6);
    this.shadowCatcher.position.x = c.x;
    this.shadowCatcher.position.z = c.z;
    this.renderer.shadowMap.needsUpdate = true;
  }

  // Frame loop

  private request = () => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    this.raf = 0;
    if (this.w === 0) return;
    // Real elapsed time, so a transition takes as long on a slow graphics card as on a fast one.
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.25) : 1 / 60;

    const model = this.model;
    const moving = model.update(dt);
    if (moving) this.renderer.shadowMap.needsUpdate = true;
    if (model.layoutChanged) {
      model.layoutChanged = false;
      if (this.autoFit) this.fit(this.framed);
      else this.aimSun(model.bounds());
      this.framed = true;
    }

    if (this.flight) {
      const { from, to, start } = this.flight;
      const t = Math.min(1, (now - start) / FLIGHT_MS);
      const k = easeInOut(Math.max(0, t));
      const mix = (a: number, b: number) => a + (b - a) * k;
      this.setPose({
        target: from.target.clone().lerp(to.target, k),
        theta: mix(from.theta, to.theta),
        phi: mix(from.phi, to.phi),
        radius: mix(from.radius, to.radius),
      });
      if (t >= 1) this.flight = null;
    } else {
      this.controls.update();
    }

    if (this.pointerMoved) {
      this.pointerMoved = false;
      this.updateHover();
    }

    this.renderer.render(this.scene, this.camera);
    const distance = this.camera.position.distanceTo(this.controls.target);
    const pitch = (HOST_PITCH * this.h) / (2 * distance * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    this.labels.update(
      model.labels(this.planView).filter((l) => (l.spacing ?? 0) <= pitch),
      this.name === 'route' ? this.route.axis() : [],
      this.camera,
      this.w,
      this.h,
      this.showLabels,
    );
    const running = moving || this.flight !== null;
    this.last = running ? now : 0;
    if (running) this.request();
  };

  private framed = false;

  private onResize = () => {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w === this.w && h === this.h) return;
    const wasHidden = this.w === 0;
    this.w = w;
    this.h = h;
    if (w === 0 || h === 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.autoFit || wasHidden) this.fit(false);
    // Draw in the same task: a resized canvas is blank until the next render.
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.frame(performance.now());
  };

  // Pointer

  private onControlStart = () => {
    this.flight = null;
    this.dragging = true;
    this.clearHover();
  };

  private onControlEnd = () => {
    this.dragging = false;
  };

  private onMove = (e: PointerEvent) => {
    this.pointer = { x: e.offsetX, y: e.offsetY };
    if (this.dragging) {
      if (Math.hypot(e.offsetX - this.down.x, e.offsetY - this.down.y) > 4) this.autoFit = false;
      return;
    }
    this.pointerMoved = true;
    this.request();
  };

  private onLeave = () => {
    this.pointer = null;
    this.clearHover();
  };

  private onDown = (e: PointerEvent) => {
    this.down = { x: e.offsetX, y: e.offsetY };
  };

  private onUp = (e: PointerEvent) => {
    if (e.button !== 0 || Math.hypot(e.offsetX - this.down.x, e.offsetY - this.down.y) > 4) return;
    const hit = this.pickAt(e.offsetX, e.offsetY);
    this.cb.onSelect(this.name, hit?.id ?? this.labels.hit(e.offsetX, e.offsetY));
  };

  private pickAt(x: number, y: number): Pick | null {
    this.ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, 1 - (y / this.h) * 2), this.camera);
    return this.model.pick(this.ray);
  }

  private updateHover() {
    if (!this.pointer || this.dragging) return;
    const hit = this.pickAt(this.pointer.x, this.pointer.y);
    const labelId = hit ? null : this.labels.hit(this.pointer.x, this.pointer.y);
    const id = hit?.id ?? labelId ?? '';
    this.renderer.domElement.style.cursor = id ? 'pointer' : 'default';
    if (id !== this.hoverId) {
      this.hoverId = id;
      this.model.setHovered(id || null);
    }
    this.cb.onHover(hit ? { ...hit, ...this.pointer } : null);
  }

  private clearHover() {
    if (this.hoverId) {
      this.hoverId = '';
      this.model.setHovered(null);
      this.request();
    }
    this.renderer.domElement.style.cursor = 'default';
    this.cb.onHover(null);
  }
}
