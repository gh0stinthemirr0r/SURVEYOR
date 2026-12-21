import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type {
  HostScanResult,
  HoverPayload,
  ProjectedLabel,
  RouteInfo,
  ScanDiffResult,
  TrafficMetricTick,
  ViewMode,
} from '../types';
import { TopologyLayer, type PickableEntry } from './modes/TopologyLayer';
import { TelemetryLayer } from './modes/TelemetryLayer';
import { RouteLayer } from './modes/RouteLayer';
import { MatrixLayer } from './modes/MatrixLayer';

const RADAR_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RADAR_FRAG = `
  uniform float uTime;
  uniform float uScanActive;
  uniform float uWavePhase;
  uniform vec3 uPrimary;
  uniform vec3 uSecondary;
  varying vec2 vUv;

  void main() {
    float r = length(vUv);
    if (r > 1.0) discard;

    float angle = atan(vUv.y, vUv.x);

    // Concentric range rings
    float rings = smoothstep(0.012, 0.0, abs(fract(r * 6.0) - 0.5) - 0.015);
    float majorRings = smoothstep(0.008, 0.0, abs(r - 0.33)) +
                       smoothstep(0.008, 0.0, abs(r - 0.66)) +
                       smoothstep(0.010, 0.0, abs(r - 0.99));

    // Radial azimuth lines (12 major spokes)
    float spoke = abs(sin(angle * 6.0));
    float radials = smoothstep(0.018, 0.0, spoke) * smoothstep(0.06, 0.2, r);

    // Fine cartesian micro-grid
    vec2 g = abs(fract(vUv * 18.0 - 0.5) - 0.5) / 0.03;
    float microGrid = (1.0 - min(min(g.x, g.y), 1.0)) * 0.14;

    // Rotating emerald radar sweep beam
    float sweepSpeed = mix(0.45, 2.2, uScanActive);
    float sweepAngle = -uTime * sweepSpeed;
    float diff = mod(angle - sweepAngle + 6.2831853, 6.2831853);
    float sweep = exp(-diff * 3.8) * smoothstep(1.0, 0.05, r) * mix(0.32, 0.62, uScanActive);
    float leadLine = smoothstep(0.03, 0.0, diff) * smoothstep(1.0, 0.08, r) * 0.7;

    // Expanding scan shockwave pulse ring
    float waveDist = abs(r - uWavePhase);
    float shockwave = smoothstep(0.055, 0.0, waveDist) * (1.0 - uWavePhase) * uScanActive * 1.15;

    float fade = smoothstep(1.0, 0.25, r);
    vec3 col = uPrimary * (rings * 0.18 + sweep + leadLine + shockwave)
             + uSecondary * (majorRings * 0.32 + radials * 0.2 + microGrid);

    float alpha = clamp((rings * 0.22 + majorRings * 0.38 + radials * 0.2 + microGrid * 0.5 + sweep + leadLine * 0.6 + shockwave) * fade, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
  }
`;

const STAR_VERT = `
  attribute float aSize;
  attribute vec3 aColor;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (220.0 / max(1.0, -mvPos.z));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STAR_FRAG = `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor, glow * 0.85);
  }
`;

export interface SceneCallbacks {
  onSelectHost?: (ip: string | null) => void;
  onSelectHop?: (hopNumber: number) => void;
  onHover?: (payload: HoverPayload | null) => void;
  onLabels?: (labels: ProjectedLabel[]) => void;
}

export class SurveyorScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private radarUniforms: {
    uTime: { value: number };
    uScanActive: { value: number };
    uWavePhase: { value: number };
    uPrimary: { value: THREE.Color };
    uSecondary: { value: THREE.Color };
  };
  private starfield: THREE.Points;

  private topology = new TopologyLayer();
  private telemetry = new TelemetryLayer();
  private routeLayer = new RouteLayer();
  private matrixLayer = new MatrixLayer();

  private mode: ViewMode = 'topology';
  private showLabels = true;
  private autoOrbit = true;
  private isScanning = false;
  private bloomEnabled = true;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-9, -9);
  private pointerClient = { x: 0, y: 0 };
  private pointerDownPos = { x: 0, y: 0 };

  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private rafId = 0;
  private clock = new THREE.Clock();
  private callbacks: SceneCallbacks;
  private resizeObserver: ResizeObserver;
  private labelFrame = 0;

  constructor(container: HTMLElement, callbacks: SceneCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05070c);
    this.scene.fog = new THREE.FogExp2(0x05070c, 0.0115);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 320);
    this.camera.position.set(22, 19, 30);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    // Post-processing bloom pipeline
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.62, 0.55, 0.32);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // OrbitControls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 95;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.autoRotate = this.autoOrbit;
    this.controls.autoRotateSpeed = 0.38;
    this.controls.target.set(0, 2.2, 0);

    // Lighting
    this.scene.add(new THREE.AmbientLight(0x1f364d, 0.9));
    const keyLight = new THREE.DirectionalLight(0x98fff0, 1.4);
    keyLight.position.set(24, 38, 18);
    this.scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x00d4ff, 2.2, 85);
    rimLight.position.set(-22, 16, -24);
    this.scene.add(rimLight);

    const warmLight = new THREE.PointLight(0x9d6cff, 1.6, 80);
    warmLight.position.set(28, 12, -26);
    this.scene.add(warmLight);

    // Custom GLSL Polar Radar Floor
    this.radarUniforms = {
      uTime: { value: 0 },
      uScanActive: { value: 0 },
      uWavePhase: { value: 0 },
      uPrimary: { value: new THREE.Color(0x00f5b4) },
      uSecondary: { value: new THREE.Color(0x00d4ff) },
    };
    const radarFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(92, 92),
      new THREE.ShaderMaterial({
        uniforms: this.radarUniforms,
        vertexShader: RADAR_VERT,
        fragmentShader: RADAR_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    radarFloor.rotation.x = -Math.PI / 2;
    this.scene.add(radarFloor);

    // Orbital Starfield / Data Dust
    this.starfield = this.createStarfield();
    this.scene.add(this.starfield);

    // Add 4 mode layers
    this.scene.add(this.topology.group);
    this.scene.add(this.telemetry.group);
    this.scene.add(this.routeLayer.group);
    this.scene.add(this.matrixLayer.group);
    this.applyModeVisibility();

    // Pointer listeners
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerup', this.onPointerUp);
    this.controls.addEventListener('start', this.cancelCameraFly);

    this.resizeObserver = new ResizeObserver(this.handleResize);
    this.resizeObserver.observe(container);

    this.animate();
  }

  private createStarfield(): THREE.Points {
    const count = 1800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const palette = [
      new THREE.Color(0x00f5b4),
      new THREE.Color(0x00d4ff),
      new THREE.Color(0x9d6cff),
      new THREE.Color(0xccefff),
    ];

    for (let i = 0; i < count; i++) {
      const r = 28 + Math.random() * 115;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.72 - 12;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      sizes[i] = 1.2 + Math.random() * 2.8;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    return new THREE.Points(geo, mat);
  }

  private cancelCameraFly = () => {
    this.camGoalPos = null;
    this.camGoalTarget = null;
  };

  public flyTo(pos: THREE.Vector3, target: THREE.Vector3) {
    this.camGoalPos = pos.clone();
    this.camGoalTarget = target.clone();
  }

  public resetCamera() {
    switch (this.mode) {
      case 'topology':
        this.flyTo(new THREE.Vector3(22, 19, 30), new THREE.Vector3(0, 2.2, 0));
        break;
      case 'telemetry':
        this.flyTo(new THREE.Vector3(0, 14.5, 29), new THREE.Vector3(0, 3.6, 0));
        break;
      case 'route':
        this.flyTo(new THREE.Vector3(0, 13.5, 32), new THREE.Vector3(0, 3.5, 0));
        break;
      case 'matrix':
        this.flyTo(new THREE.Vector3(24, 21, 26), new THREE.Vector3(0, 2.6, 0));
        break;
    }
  }

  public focusHost(ip: string) {
    if (this.mode !== 'topology') {
      this.setMode('topology');
    }
    const worldPos = this.topology.getHostWorldPos(ip);
    if (!worldPos) return;
    const dir = worldPos.clone().normalize();
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    const camPos = worldPos.clone().add(dir.multiplyScalar(11)).add(new THREE.Vector3(0, 5.8, 0));
    this.flyTo(camPos, worldPos);
  }

  public setMode(mode: ViewMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.applyModeVisibility();
    this.resetCamera();
    this.callbacks.onHover?.(null);
  }

  private applyModeVisibility() {
    this.topology.group.visible = this.mode === 'topology';
    this.telemetry.group.visible = this.mode === 'telemetry';
    this.routeLayer.group.visible = this.mode === 'route';
    this.matrixLayer.group.visible = this.mode === 'matrix';

    // Tune floor palette subtly per mode
    if (this.mode === 'telemetry') {
      this.radarUniforms.uPrimary.value.setHex(0x00d4ff);
      this.radarUniforms.uSecondary.value.setHex(0x9d6cff);
    } else if (this.mode === 'route') {
      this.radarUniforms.uPrimary.value.setHex(0x00d4ff);
      this.radarUniforms.uSecondary.value.setHex(0x00f5b4);
    } else if (this.mode === 'matrix') {
      this.radarUniforms.uPrimary.value.setHex(0xffb020);
      this.radarUniforms.uSecondary.value.setHex(0xff3b6b);
    } else {
      this.radarUniforms.uPrimary.value.setHex(0x00f5b4);
      this.radarUniforms.uSecondary.value.setHex(0x00d4ff);
    }
  }

  public setHosts(hosts: HostScanResult[]) {
    this.topology.setHosts(hosts);
  }

  public setSelectedHost(ip: string | null) {
    this.topology.setSelectedHost(ip);
  }

  public setTrafficTicks(ticks: TrafficMetricTick[], isRunning: boolean) {
    this.telemetry.setTicks(ticks, isRunning);
  }

  public setRoute(route: RouteInfo | null) {
    this.routeLayer.setRoute(route);
  }

  public setSelectedHop(hopNumber: number | null) {
    this.routeLayer.setSelectedHop(hopNumber);
  }

  public setMatrixData(hosts: HostScanResult[], diff: ScanDiffResult | null, preferDiff: boolean) {
    this.matrixLayer.setData(hosts, diff, preferDiff);
  }

  public setScanning(active: boolean) {
    this.isScanning = active;
  }

  public setAutoOrbit(enabled: boolean) {
    this.autoOrbit = enabled;
    this.controls.autoRotate = enabled;
  }

  public setShowLabels(enabled: boolean) {
    this.showLabels = enabled;
    if (!enabled) {
      this.callbacks.onLabels?.([]);
    }
  }

  public setBloom(enabled: boolean, strength = 0.62) {
    this.bloomEnabled = enabled;
    this.bloomPass.strength = strength;
  }

  public setStarfieldVisible(visible: boolean) {
    this.starfield.visible = visible;
  }

  private currentPickables(): THREE.Object3D[] {
    switch (this.mode) {
      case 'topology':
        return this.topology.getPickables();
      case 'route':
        return this.routeLayer.getPickables();
      case 'matrix':
        return this.matrixLayer.getPickables();
      default:
        return [];
    }
  }

  private onPointerMove = (e: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.pointerClient.x = e.clientX;
    this.pointerClient.y = e.clientY;
  };

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent) => {
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist > 6) return; // drag/orbit, not click

    const pickables = this.currentPickables();
    if (pickables.length === 0) return;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(pickables, false);
    if (hits.length === 0) return;

    const entry = hits[0].object.userData.pickable as PickableEntry | undefined;
    if (!entry) return;

    if (entry.kind === 'hop') {
      this.callbacks.onSelectHop?.(Number(entry.id));
    } else if (entry.hostIp) {
      this.callbacks.onSelectHost?.(entry.hostIp);
      if (this.mode === 'topology') {
        this.focusHost(entry.hostIp);
      }
    }
  };

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const delta = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();

    // Update shader uniforms
    this.radarUniforms.uTime.value = elapsed;
    const targetScan = this.isScanning ? 1.0 : 0.0;
    this.radarUniforms.uScanActive.value += (targetScan - this.radarUniforms.uScanActive.value) * Math.min(1, delta * 3.5);
    this.radarUniforms.uWavePhase.value = (elapsed * 0.48) % 1.0;

    // Gentle starfield drift
    this.starfield.rotation.y += delta * 0.016;

    // Smooth camera fly-to
    if (this.camGoalPos && this.camGoalTarget) {
      const k = Math.min(1, delta * 4.2);
      this.camera.position.lerp(this.camGoalPos, k);
      this.controls.target.lerp(this.camGoalTarget, k);
      if (this.camera.position.distanceTo(this.camGoalPos) < 0.08) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    this.controls.update();

    // Update active layer animations
    if (this.mode === 'topology') this.topology.update(elapsed, delta, this.isScanning);
    else if (this.mode === 'telemetry') this.telemetry.update(elapsed, delta);
    else if (this.mode === 'route') this.routeLayer.update(elapsed, delta);
    else if (this.mode === 'matrix') this.matrixLayer.update(elapsed, delta);

    // Raycast hover detection
    const pickables = this.currentPickables();
    if (pickables.length > 0 && this.pointer.x >= -1 && this.pointer.x <= 1) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(pickables, false);
      if (hits.length > 0) {
        const entry = hits[0].object.userData.pickable as PickableEntry | undefined;
        if (entry) {
          this.renderer.domElement.style.cursor = 'pointer';
          this.topology.setHovered(entry.hostIp ?? null);
          this.callbacks.onHover?.({
            id: entry.id,
            kind: entry.kind,
            title: entry.title,
            subtitle: entry.subtitle,
            meta: entry.meta,
            color: entry.color,
            x: this.pointerClient.x,
            y: this.pointerClient.y,
          });
        }
      } else {
        this.renderer.domElement.style.cursor = 'grab';
        this.topology.setHovered(null);
        this.callbacks.onHover?.(null);
      }
    } else {
      this.renderer.domElement.style.cursor = 'grab';
    }

    // Render frame
    if (this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Throttle 3D->2D label projection slightly (every 2 frames) for ultra-smooth FPS
    this.labelFrame = (this.labelFrame + 1) % 2;
    if (this.labelFrame === 0 && this.callbacks.onLabels) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      let labels: ProjectedLabel[] = [];
      if (this.mode === 'topology') labels = this.topology.projectLabels(this.camera, w, h, this.showLabels);
      else if (this.mode === 'telemetry') labels = this.telemetry.projectLabels(this.camera, w, h, this.showLabels);
      else if (this.mode === 'route') labels = this.routeLayer.projectLabels(this.camera, w, h, this.showLabels);
      else if (this.mode === 'matrix') labels = this.matrixLayer.projectLabels(this.camera, w, h, this.showLabels);
      this.callbacks.onLabels(labels);
    }
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerup', this.onPointerUp);
    this.controls.removeEventListener('start', this.cancelCameraFly);
    this.controls.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
