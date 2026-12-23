// Small tools for lines made of points in metres.
import type { Pt } from './geo.ts';

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function lengthOf(pts: readonly Pt[]): number {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  return total;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boxOf(pts: readonly Pt[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of pts) {
    if (p.x < box.minX) box.minX = p.x;
    if (p.y < box.minY) box.minY = p.y;
    if (p.x > box.maxX) box.maxX = p.x;
    if (p.y > box.maxY) box.maxY = p.y;
  }
  return box;
}

/** How big a shape is, as one number: the diagonal of its bounding box. */
export function sizeOf(pts: readonly Pt[]): number {
  const b = boxOf(pts);
  return Math.hypot(b.maxX - b.minX, b.maxY - b.minY);
}

/** Distance from point (px, py) to the segment a-b. */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Points every `step` metres along the line, always including both ends. */
export function resample(pts: readonly Pt[], step: number): Pt[] {
  if (pts.length === 0) return [];
  const out: Pt[] = [{ ...pts[0] }];
  const total = lengthOf(pts);
  if (total === 0) return out;
  const pieces = Math.max(1, Math.round(total / step));
  const gap = total / pieces;
  let next = gap;
  let walked = 0;
  for (let i = 1; i < pts.length && out.length < pieces; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = dist(a, b);
    while (out.length < pieces && walked + seg >= next - 1e-9) {
      const t = seg === 0 ? 0 : (next - walked) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      next += gap;
    }
    walked += seg;
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

/**
 * The points a route is steered through: one every `step` metres, plus every sharp corner of the
 * line. Without the corners, the tip of a star or the top of a letter can fall between two points
 * and get cut off.
 */
export function steerPoints(pts: readonly Pt[], step: number, sharpDegrees = 50): Pt[] {
  // Tidy the line first, so the wobble of a finger doesn't read as corners.
  const tidy = simplify(pts, Math.min(8, step / 6));
  if (tidy.length < 3) return resample(tidy, step);
  const out: Pt[] = [];
  let runStart = 0;
  const endRun = (to: number) => {
    const run = resample(tidy.slice(runStart, to + 1), step);
    // The run's first point is the previous run's last.
    for (let i = out.length ? 1 : 0; i < run.length; i++) out.push(run[i]);
    runStart = to;
  };
  for (let i = 1; i < tidy.length - 1; i++) {
    const ax = tidy[i].x - tidy[i - 1].x;
    const ay = tidy[i].y - tidy[i - 1].y;
    const bx = tidy[i + 1].x - tidy[i].x;
    const by = tidy[i + 1].y - tidy[i].y;
    const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * (180 / Math.PI);
    if (turn >= sharpDegrees) endRun(i);
  }
  endRun(tidy.length - 1);
  return out;
}

/** Drops points that sit within `tolerance` metres of the line through their neighbours. */
export function simplify(pts: readonly Pt[], tolerance: number): Pt[] {
  if (pts.length <= 2) return pts.map((p) => ({ ...p }));
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let worst = -1;
    let worstDist = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distToSegment(pts[i].x, pts[i].y, pts[from].x, pts[from].y, pts[to].x, pts[to].y);
      if (d > worstDist) {
        worstDist = d;
        worst = i;
      }
    }
    if (worst !== -1) {
      keep[worst] = 1;
      stack.push([from, worst], [worst, to]);
    }
  }
  return pts.filter((_, i) => keep[i]).map((p) => ({ ...p }));
}

/** Move, turn and resize a shape about its own centre. */
export interface Transform {
  dx: number;
  dy: number;
  /** Degrees, clockwise on the map. */
  turn: number;
  scale: number;
}

export const NO_TRANSFORM: Transform = { dx: 0, dy: 0, turn: 0, scale: 1 };

export function applyTransform(pts: readonly Pt[], t: Transform): Pt[] {
  const b = boxOf(pts);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const cos = Math.cos((t.turn * Math.PI) / 180) * t.scale;
  const sin = Math.sin((t.turn * Math.PI) / 180) * t.scale;
  return pts.map((p) => ({
    x: cx + t.dx + (p.x - cx) * cos - (p.y - cy) * sin,
    y: cy + t.dy + (p.x - cx) * sin + (p.y - cy) * cos,
  }));
}

/**
 * Finds how far a point is from a set of segments without checking every segment:
 * segments are filed in square cells, and a lookup opens only the cells within reach.
 */
export class SegmentIndex {
  private readonly cell: number;
  private readonly cells = new Map<number, number[]>();
  private readonly ax: number[] = [];
  private readonly ay: number[] = [];
  private readonly bx: number[] = [];
  private readonly by: number[] = [];
  /** The segment the last `distance` call found nearest, or -1 when none was within reach. */
  found = -1;

  constructor(cell: number) {
    this.cell = cell;
  }

  static ofLine(pts: readonly Pt[], cell: number): SegmentIndex {
    const index = new SegmentIndex(cell);
    for (let i = 1; i < pts.length; i++) index.add(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
    if (pts.length === 1) index.add(pts[0].x, pts[0].y, pts[0].x, pts[0].y);
    return index;
  }

  get size(): number {
    return this.ax.length;
  }

  /** Adds a segment and returns its number. */
  add(ax: number, ay: number, bx: number, by: number): number {
    const id = this.ax.length;
    this.ax.push(ax);
    this.ay.push(ay);
    this.bx.push(bx);
    this.by.push(by);
    const c = this.cell;
    const x0 = Math.floor(Math.min(ax, bx) / c);
    const x1 = Math.floor(Math.max(ax, bx) / c);
    const y0 = Math.floor(Math.min(ay, by) / c);
    const y1 = Math.floor(Math.max(ay, by) / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = cellKey(cx, cy);
        const list = this.cells.get(key);
        if (list) list.push(id);
        else this.cells.set(key, [id]);
      }
    }
    return id;
  }

  /**
   * Distance to the nearest segment, or `maxDist` when nothing is that close.
   * `skip` leaves chosen segments out of the search.
   */
  distance(x: number, y: number, maxDist: number, skip?: (segment: number) => boolean): number {
    const c = this.cell;
    const cx = Math.floor(x / c);
    const cy = Math.floor(y / c);
    const reach = Math.ceil(maxDist / c);
    let best = maxDist;
    this.found = -1;
    for (let ring = 0; ring <= reach; ring++) {
      // Nothing in this ring or beyond can beat what we already have.
      if ((ring - 1) * c > best) break;
      for (let ix = cx - ring; ix <= cx + ring; ix++) {
        for (let iy = cy - ring; iy <= cy + ring; iy++) {
          if (Math.max(Math.abs(ix - cx), Math.abs(iy - cy)) !== ring) continue;
          const list = this.cells.get(cellKey(ix, iy));
          if (!list) continue;
          for (const id of list) {
            if (skip?.(id)) continue;
            const d = distToSegment(x, y, this.ax[id], this.ay[id], this.bx[id], this.by[id]);
            if (d < best) {
              best = d;
              this.found = id;
            }
          }
        }
      }
    }
    return best;
  }
}

/** One number for a cell position. Cells stay well inside +-2^25 in each direction. */
export function cellKey(cx: number, cy: number): number {
  return (cx + 33_554_432) * 67_108_864 + (cy + 33_554_432);
}
