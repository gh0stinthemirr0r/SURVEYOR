import * as THREE from 'three';
import type { ScenePalette } from './palette';

export interface LabelSpec {
  id: string;
  text: string;
  sub?: string;
  pos: THREE.Vector3;
  priority: number;
  /** Shown only while neighbouring hosts are at least this many pixels apart. */
  spacing?: number;
  selected?: boolean;
}

export interface Pick {
  kind: 'host' | 'port' | 'finding' | 'hop';
  /** Host address or hop number to select on click. */
  id: string;
  title: string;
  lines: string[];
}

export interface SceneModel {
  readonly group: THREE.Group;
  /** Set when the layout changed size, cleared by the viewport once it has refitted. */
  layoutChanged: boolean;
  bounds(): THREE.Box3;
  /** Points that must be in frame when the view is fitted. */
  outline(): THREE.Vector3[];
  /** Advances transitions; returns true while something is still moving. */
  update(dt: number): boolean;
  pick(ray: THREE.Raycaster): Pick | null;
  /** `plan` is true when looking straight down, where a name above an object would cover it. */
  labels(plan: boolean): LabelSpec[];
  setPalette(p: ScenePalette): void;
  setHovered(id: string | null): void;
}

export const boxCorners = (b: THREE.Box3) =>
  [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z),
  );
