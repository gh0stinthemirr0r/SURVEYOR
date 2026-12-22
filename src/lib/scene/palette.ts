import * as THREE from 'three';
import type { Severity } from '../types';

/** Scene colours come from the same CSS custom properties as the rest of the interface. */
export interface ScenePalette {
  ground: THREE.Color;
  pad: THREE.Color;
  link: THREE.Color;
  object: THREE.Color;
  plate: THREE.Color;
  tile: THREE.Color;
  accent: THREE.Color;
  critical: THREE.Color;
  high: THREE.Color;
  medium: THREE.Color;
  low: THREE.Color;
  added: THREE.Color;
  changed: THREE.Color;
  removed: THREE.Color;
  /** CSS colour for lettering drawn onto textures. */
  ink: string;
}

export function readPalette(): ScenePalette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const c = (name: string) => new THREE.Color(v(name));
  return {
    ground: c('map-ground'),
    pad: c('map-pad'),
    link: c('map-link'),
    object: c('map-object'),
    plate: c('map-plate'),
    tile: c('map-tile'),
    accent: c('accent'),
    critical: c('critical'),
    high: c('high'),
    medium: c('medium'),
    low: c('low'),
    added: c('added'),
    changed: c('changed'),
    removed: c('removed'),
    ink: v('map-ink'),
  };
}

export const severityColor = (p: ScenePalette, s: Severity): THREE.Color => (s === 'info' ? p.low : p[s]);
