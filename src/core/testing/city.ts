// A made-up city for tests: a square grid of streets, and tiles that contain it.
import { PbfWriter } from 'pbf';
import { Frame } from '../geo.ts';
import { buildNetwork, type Network } from '../network.ts';
import type { RawLine } from '../tiles.ts';

/** One world unit is one metre in tests, so coordinates read as metres. */
export const METRES = new Frame(0, 0, 1);

export function street(points: [number, number][], level = 0, weight = 1): RawLine {
  return { xs: points.map((p) => p[0]), ys: points.map((p) => p[1]), level, weight };
}

/**
 * Streets every `block` metres, from 0 to `size` both ways. Each street is one long line with no
 * points at the crossings, the way the tiles deliver them.
 */
export function gridStreets(size = 2000, block = 100): RawLine[] {
  const lines: RawLine[] = [];
  for (let at = 0; at <= size; at += block) {
    lines.push(street([[0, at], [size, at]]));
    lines.push(street([[at, 0], [at, size]]));
  }
  return lines;
}

export function gridCity(size = 2000, block = 100, extra: RawLine[] = []): Network {
  return buildNetwork([...gridStreets(size, block), ...extra], METRES);
}

export interface TileFeature {
  /** 2 is a line, 3 an area. */
  type: 2 | 3;
  props: Record<string, string | number>;
  /** Points in tile units, 0 to 4096. */
  points: [number, number][];
}

/** Encodes a vector tile with one layer, enough like the real thing for the decoder. */
export function encodeTile(features: TileFeature[], layerName = 'transportation'): Uint8Array {
  const keys: string[] = [];
  const values: (string | number)[] = [];
  const zigzag = (n: number) => (n << 1) ^ (n >> 31);
  const pbf = new PbfWriter();
  pbf.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2);
    layer.writeStringField(1, layerName);
    for (const feature of features) {
      layer.writeMessage(2, (_f, out) => {
        const tags: number[] = [];
        for (const [key, value] of Object.entries(feature.props)) {
          if (!keys.includes(key)) keys.push(key);
          if (!values.includes(value)) values.push(value);
          tags.push(keys.indexOf(key), values.indexOf(value));
        }
        out.writePackedVarint(2, tags);
        out.writeVarintField(3, feature.type);
        const geometry: number[] = [];
        let x = 0;
        let y = 0;
        feature.points.forEach(([px, py], i) => {
          if (i === 0) geometry.push((1 & 0x7) | (1 << 3));
          if (i === 1) geometry.push((2 & 0x7) | ((feature.points.length - 1) << 3));
          geometry.push(zigzag(px - x), zigzag(py - y));
          x = px;
          y = py;
        });
        out.writePackedVarint(4, geometry);
      }, null);
    }
    for (const key of keys) layer.writeStringField(3, key);
    for (const value of values) {
      layer.writeMessage(4, (_v, out) => {
        if (typeof value === 'string') out.writeStringField(1, value);
        else out.writeVarintField(4, value);
      }, null);
    }
    layer.writeVarintField(5, 4096);
  }, pbf);
  return pbf.finish();
}

/** A tile whose streets form a grid every `block` units and run right up to its edges. */
export function gridTile(block = 256): Uint8Array {
  const features: TileFeature[] = [];
  for (let at = 0; at <= 4096; at += block) {
    features.push({ type: 2, props: { class: 'minor' }, points: [[0, at], [4096, at]] });
    features.push({ type: 2, props: { class: 'minor' }, points: [[at, 0], [at, 4096]] });
  }
  return encodeTile(features);
}
