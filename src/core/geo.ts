// Coordinates. Three spaces are used:
//  - lon/lat, for the map and for files people take away (GPX, share links);
//  - "world units": the integer grid the map tiles are drawn on at zoom 14 (4096 units a tile);
//  - metres in a local frame around the drawing, for every distance the route finder measures.

export const TILE_ZOOM = 14;
export const TILE_EXTENT = 4096;
/** Width of the whole world in tile units at TILE_ZOOM (2^26). */
export const WORLD_UNITS = 2 ** TILE_ZOOM * TILE_EXTENT;
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;

/** [longitude, latitude] in degrees. */
export type LonLat = [number, number];
/** A point in metres: x grows east, y grows south (the same way tiles and screens count). */
export interface Pt {
  x: number;
  y: number;
}

export function lonLatToWorld(lon: number, lat: number): [number, number] {
  const s = Math.sin((lat * Math.PI) / 180);
  const x = (lon + 180) / 360;
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return [x * WORLD_UNITS, y * WORLD_UNITS];
}

export function worldToLonLat(wx: number, wy: number): LonLat {
  const lon = (wx / WORLD_UNITS) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / WORLD_UNITS;
  return [lon, (180 / Math.PI) * Math.atan(Math.sinh(n))];
}

/** A flat metre grid around one place. Good to well under 1% across a city-sized drawing. */
export class Frame {
  readonly originX: number;
  readonly originY: number;
  readonly metresPerUnit: number;

  constructor(originX: number, originY: number, metresPerUnit: number) {
    this.originX = originX;
    this.originY = originY;
    this.metresPerUnit = metresPerUnit;
  }

  static around(lon: number, lat: number): Frame {
    const [wx, wy] = lonLatToWorld(lon, lat);
    const metresPerUnit = (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / WORLD_UNITS;
    return new Frame(Math.round(wx), Math.round(wy), metresPerUnit);
  }

  fromWorld(wx: number, wy: number): Pt {
    return { x: (wx - this.originX) * this.metresPerUnit, y: (wy - this.originY) * this.metresPerUnit };
  }

  toMetres(p: LonLat): Pt {
    const [wx, wy] = lonLatToWorld(p[0], p[1]);
    return this.fromWorld(wx, wy);
  }

  toLonLat(p: Pt): LonLat {
    return worldToLonLat(p.x / this.metresPerUnit + this.originX, p.y / this.metresPerUnit + this.originY);
  }
}
