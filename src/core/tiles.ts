// Reads the streets out of the same vector tiles that draw the map (OpenMapTiles schema, zoom 14).
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { TILE_EXTENT, TILE_ZOOM, lonLatToWorld } from './geo.ts';

/** One street piece from a tile, in whole world units. */
export interface RawLine {
  xs: number[];
  ys: number[];
  /** 0 is the ground. Bridges sit above it and tunnels below, so they don't join what they cross. */
  level: number;
  /** How much a metre on this street costs a walker, compared with a quiet street (1). */
  weight: number;
}

export interface TileId {
  x: number;
  y: number;
}

type Props = Record<string, unknown>;

/** Walking cost for a street, or null when people shouldn't be sent along it. */
export function walkWeight(props: Props): number | null {
  const cls = String(props.class ?? '');
  if (props.indoor === 1 || props.expressway === 1) return null;
  const foot = props.foot;
  if (foot === 'no' || foot === 'private') return null;
  if (props.access === 'no' && foot !== 'yes' && foot !== 'designated' && foot !== 'permissive') return null;
  switch (cls) {
    case 'trunk':
      return 1.4;
    case 'primary':
      return 1.15;
    case 'secondary':
      return 1.05;
    case 'tertiary':
    case 'minor':
      return 1;
    case 'service':
      return 1.1;
    case 'track':
    case 'pier':
      return 1.15;
    case 'path':
      // Platforms and corridors belong to stations, mostly behind ticket gates.
      if (props.subclass === 'platform' || props.subclass === 'corridor') return null;
      return props.subclass === 'steps' ? 1.2 : 0.95;
    default:
      // Motorways, railways, ferries, busways, raceways and anything still being built.
      return null;
  }
}

export function levelOf(props: Props): number {
  if (typeof props.layer === 'number') return props.layer;
  if (props.brunnel === 'bridge') return 1;
  if (props.brunnel === 'tunnel') return -1;
  return 0;
}

/**
 * Cuts a line to the square [0, extent]. Tiles carry a little of their neighbours' streets around
 * the edge; cutting that off leaves every stretch of street in exactly one tile.
 */
export function clipToTile(pts: readonly (readonly [number, number])[], extent: number): [number, number][][] {
  const pieces: [number, number][][] = [];
  let current: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    // Liang-Barsky: the part of a-b inside the square is t in [t0, t1].
    let t0 = 0;
    let t1 = 1;
    const dx = bx - ax;
    const dy = by - ay;
    let inside = true;
    for (const [p, q] of [
      [-dx, ax],
      [dx, extent - ax],
      [-dy, ay],
      [dy, extent - ay],
    ]) {
      if (p === 0) {
        if (q < 0) inside = false;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (!inside || t0 > t1) {
      if (current.length > 1) pieces.push(current);
      current = [];
      continue;
    }
    const start: [number, number] = [ax + dx * t0, ay + dy * t0];
    const end: [number, number] = [ax + dx * t1, ay + dy * t1];
    if (current.length === 0) current.push(start);
    if (t0 < t1) current.push(end);
    if (t1 < 1) {
      if (current.length > 1) pieces.push(current);
      current = [];
    }
  }
  if (current.length > 1) pieces.push(current);
  return pieces;
}

/** The walkable streets of one tile. */
export function decodeTile(data: ArrayBuffer | Uint8Array, tile: TileId): RawLine[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const layer = new VectorTile(new PbfReader(bytes)).layers.transportation;
  const lines: RawLine[] = [];
  if (!layer) return lines;
  const scale = TILE_EXTENT / layer.extent;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    if (feature.type !== 2) continue;
    const weight = walkWeight(feature.properties);
    if (weight === null) continue;
    const level = levelOf(feature.properties);
    for (const ring of feature.loadGeometry()) {
      const pts = ring.map((p) => [p.x * scale, p.y * scale] as const);
      for (const piece of clipToTile(pts, TILE_EXTENT)) {
        const line = toRawLine(piece, tile, level, weight);
        if (line) lines.push(line);
      }
    }
  }
  return lines;
}

function toRawLine(piece: [number, number][], tile: TileId, level: number, weight: number): RawLine | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of piece) {
    const x = tile.x * TILE_EXTENT + Math.round(px);
    const y = tile.y * TILE_EXTENT + Math.round(py);
    if (xs.length && xs[xs.length - 1] === x && ys[ys.length - 1] === y) continue;
    xs.push(x);
    ys.push(y);
  }
  return xs.length > 1 ? { xs, ys, level, weight } : null;
}

/** Every zoom-14 tile that touches the box. */
export function tilesCovering(minLon: number, minLat: number, maxLon: number, maxLat: number): TileId[] {
  const [x0, y0] = lonLatToWorld(minLon, maxLat);
  const [x1, y1] = lonLatToWorld(maxLon, minLat);
  const max = 2 ** TILE_ZOOM - 1;
  const clamp = (v: number) => Math.min(max, Math.max(0, Math.floor(v / TILE_EXTENT)));
  const tiles: TileId[] = [];
  for (let x = clamp(x0); x <= clamp(x1); x++) for (let y = clamp(y0); y <= clamp(y1); y++) tiles.push({ x, y });
  return tiles;
}
