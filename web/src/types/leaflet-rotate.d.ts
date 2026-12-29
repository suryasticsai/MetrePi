import type { Map as LeafletMap } from 'leaflet';

export interface RotatableMap extends LeafletMap {
  setBearing?: (theta: number, options?: { animate?: boolean }) => void;
  getBearing?: () => number;
  rotateControl?: { remove: () => void };
}

declare module 'leaflet' {
  interface MapOptions {
    rotate?: boolean;
    bearing?: number;
    pitch?: number;
    rotateControl?: boolean;
  }
}
