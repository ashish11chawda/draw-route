// Turns street lines from the tiles into a network you can walk: junctions, and the streets between.
//
// The tiles are made for drawing, not routing, so three things need mending:
//  1. Points on straight streets are thinned out, which removes the point where a side street
//     meets them. Any point that sits on another street's line is joined to it.
//  2. Two straight streets can cross where neither kept a point. Crossings are found by geometry.
//  3. A street cut at a tile edge ends a fraction of a unit away from where it resumes.
// All three only join streets on the same level, so a bridge never joins the road underneath.
import type { Frame } from './geo.ts';
import { cellKey } from './polyline.ts';
import type { RawLine } from './tiles.ts';

export interface NetworkOptions {
  /** How close (in tile units, about 0.6 m each) a point must be to a street to count as on it. */
  tolerance?: number;
  /** Keep parts you can't reach from the main network. Off by default. */
  keepIslands?: boolean;
}

/** Cell size for finding the junction nearest a point, in metres. */
const NODE_CELL = 40;

export class Network {
  /** Junction positions in metres. */
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Streets leaving junction i are entries adjStart[i] to adjStart[i + 1] of the adj arrays. */
  readonly adjStart: Int32Array;
  readonly adjTo: Int32Array;
  readonly adjLen: Float32Array;
  readonly adjWeight: Float32Array;
  /** The street's own number, the same in both directions. */
  readonly adjEdge: Int32Array;
  readonly edgeCount: number;
  private readonly cells = new Map<number, number[]>();

  constructor(
    x: Float64Array,
    y: Float64Array,
    adjStart: Int32Array,
    adjTo: Int32Array,
    adjLen: Float32Array,
    adjWeight: Float32Array,
    adjEdge: Int32Array,
    edgeCount: number,
  ) {
    this.x = x;
    this.y = y;
    this.adjStart = adjStart;
    this.adjTo = adjTo;
    this.adjLen = adjLen;
    this.adjWeight = adjWeight;
    this.adjEdge = adjEdge;
    this.edgeCount = edgeCount;
    for (let i = 0; i < x.length; i++) {
      const key = cellKey(Math.floor(x[i] / NODE_CELL), Math.floor(y[i] / NODE_CELL));
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    }
  }

  get size(): number {
    return this.x.length;
  }

  /** Calls `visit` for every junction within `radius` metres. */
  within(px: number, py: number, radius: number, visit: (node: number, distance: number) => void): void {
    const x0 = Math.floor((px - radius) / NODE_CELL);
    const x1 = Math.floor((px + radius) / NODE_CELL);
    const y0 = Math.floor((py - radius) / NODE_CELL);
    const y1 = Math.floor((py + radius) / NODE_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const list = this.cells.get(cellKey(cx, cy));
        if (!list) continue;
        for (const node of list) {
          const d = Math.hypot(this.x[node] - px, this.y[node] - py);
          if (d <= radius) visit(node, d);
        }
      }
    }
  }

  /** The junction nearest the point, or -1 when none is within `maxDist` metres. */
  nearest(px: number, py: number, maxDist: number): number {
    let best = -1;
    let bestDist = Infinity;
    // Look close by first: most lookups land right next to a street.
    for (let radius = NODE_CELL; ; radius *= 2) {
      const r = Math.min(radius, maxDist);
      this.within(px, py, r, (node, d) => {
        if (d < bestDist) {
          bestDist = d;
          best = node;
        }
      });
      if (best !== -1 || r >= maxDist) return best;
    }
  }

  /** Distance from the point to the nearest junction, capped at `maxDist`. */
  distanceToNearest(px: number, py: number, maxDist: number): number {
    const node = this.nearest(px, py, maxDist);
    return node === -1 ? maxDist : Math.hypot(this.x[node] - px, this.y[node] - py);
  }
}

export function buildNetwork(lines: readonly RawLine[], frame: Frame, options: NetworkOptions = {}): Network {
  const tolerance = options.tolerance ?? 1.75;

  // Every point of every line, laid end to end. Point i and i + 1 make a segment when they share a line.
  let count = 0;
  for (const l of lines) count += l.xs.length;
  const px: number[] = new Array(count);
  const py: number[] = new Array(count);
  const lineOf = new Int32Array(count);
  const isEnd = new Uint8Array(count);
  let at = 0;
  lines.forEach((l, li) => {
    for (let i = 0; i < l.xs.length; i++) {
      px[at] = l.xs[i];
      py[at] = l.ys[i];
      lineOf[at] = li;
      isEnd[at] = i === 0 || i === l.xs.length - 1 ? 1 : 0;
      at++;
    }
  });
  const levelAt = (point: number) => lines[lineOf[point]].level;
  const hasSegment = (point: number) => point + 1 < count && lineOf[point + 1] === lineOf[point];

  // Points known to be the same junction are merged here.
  const parent: number[] = Array.from({ length: count }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Points at exactly the same place. A line's end joins whatever is there (that is how a bridge
  // meets its road). Two points in mid-line join only on the same level.
  const samePlace = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const key = px[i] * 67_108_864 + py[i];
    const list = samePlace.get(key);
    if (list) list.push(i);
    else samePlace.set(key, [i]);
  }
  for (const list of samePlace.values()) {
    if (list.length < 2) continue;
    const end = list.find((p) => isEnd[p]);
    for (let i = 0; i < list.length; i++) {
      if (end !== undefined) union(end, list[i]);
      else for (let j = 0; j < i; j++) if (levelAt(list[i]) === levelAt(list[j])) union(list[i], list[j]);
    }
  }

  // Segments filed in cells, to find the ones near a point or crossing each other.
  const CELL = 48;
  const segCells = new Map<number, number[]>();
  for (let s = 0; s < count; s++) {
    if (!hasSegment(s)) continue;
    const x0 = Math.floor(Math.min(px[s], px[s + 1]) / CELL);
    const x1 = Math.floor(Math.max(px[s], px[s + 1]) / CELL);
    const y0 = Math.floor(Math.min(py[s], py[s + 1]) / CELL);
    const y1 = Math.floor(Math.max(py[s], py[s + 1]) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = cellKey(cx, cy);
        const list = segCells.get(key);
        if (list) list.push(s);
        else segCells.set(key, [s]);
      }
    }
  }

  // Extra points to insert into a segment: how far along it (0 to 1), and which point goes there.
  const splits = new Map<number, { t: number; point: number }[]>();
  const addSplit = (segment: number, t: number, point: number) => {
    const list = splits.get(segment);
    if (list) list.push({ t, point });
    else splits.set(segment, [{ t, point }]);
  };

  // 1 and 3: a point that sits on another street's line (or right by one of its points).
  for (let p = 0; p < count; p++) {
    const x = px[p];
    const y = py[p];
    const level = levelAt(p);
    const cx0 = Math.floor((x - tolerance) / CELL);
    const cx1 = Math.floor((x + tolerance) / CELL);
    const cy0 = Math.floor((y - tolerance) / CELL);
    const cy1 = Math.floor((y + tolerance) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const list = segCells.get(cellKey(cx, cy));
        if (!list) continue;
        for (const s of list) {
          // Not the point's own segments, and not another level.
          if (s === p || s + 1 === p || levelAt(s) !== level) continue;
          // A cell-spanning segment is listed in several cells: handle it in the first one only.
          if (cx !== cx0 || cy !== cy0) {
            const sx0 = Math.floor(Math.min(px[s], px[s + 1]) / CELL);
            const sy0 = Math.floor(Math.min(py[s], py[s + 1]) / CELL);
            if (Math.max(sx0, cx0) !== cx || Math.max(sy0, cy0) !== cy) continue;
          }
          const ax = px[s];
          const ay = py[s];
          const dx = px[s + 1] - ax;
          const dy = py[s + 1] - ay;
          const len2 = dx * dx + dy * dy;
          let t = ((x - ax) * dx + (y - ay) * dy) / len2;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          if (Math.hypot(x - ax - t * dx, y - ay - t * dy) > tolerance) continue;
          if (Math.hypot(x - ax, y - ay) <= tolerance) union(s, p);
          else if (Math.hypot(x - px[s + 1], y - py[s + 1]) <= tolerance) union(s + 1, p);
          else addSplit(s, t, p);
        }
      }
    }
  }

  // 2: segments that cross with no point at the crossing.
  const cross = (ox: number, oy: number, ax: number, ay: number, bx: number, by: number) =>
    (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  for (const [key, list] of segCells) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const u = list[j];
        if (levelAt(s) !== levelAt(u)) continue;
        // Neighbours on one line share a point; they don't cross.
        if (lineOf[s] === lineOf[u] && Math.abs(s - u) === 1) continue;
        const d1 = cross(px[s], py[s], px[s + 1], py[s + 1], px[u], py[u]);
        const d2 = cross(px[s], py[s], px[s + 1], py[s + 1], px[u + 1], py[u + 1]);
        const d3 = cross(px[u], py[u], px[u + 1], py[u + 1], px[s], py[s]);
        const d4 = cross(px[u], py[u], px[u + 1], py[u + 1], px[s + 1], py[s + 1]);
        if (!((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) || !((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) continue;
        const ts = d3 / (d3 - d4);
        const x = px[s] + (px[s + 1] - px[s]) * ts;
        const y = py[s] + (py[s + 1] - py[s]) * ts;
        // The pair shows up in every cell both segments pass through: handle it where they cross.
        if (cellKey(Math.floor(x / CELL), Math.floor(y / CELL)) !== key) continue;
        // A crossing right by an existing point was already joined above.
        if (
          Math.hypot(x - px[s], y - py[s]) <= tolerance ||
          Math.hypot(x - px[s + 1], y - py[s + 1]) <= tolerance ||
          Math.hypot(x - px[u], y - py[u]) <= tolerance ||
          Math.hypot(x - px[u + 1], y - py[u + 1]) <= tolerance
        ) {
          continue;
        }
        const point = px.length;
        px.push(x);
        py.push(y);
        parent.push(point);
        addSplit(s, ts, point);
        addSplit(u, d1 / (d1 - d2), point);
      }
    }
  }

  // Walk every segment through its inserted points and collect the streets between junctions.
  const mpu = frame.metresPerUnit;
  const edges = new Map<number, { a: number; b: number; len: number; weight: number }>();
  const total = px.length;
  for (let s = 0; s < count; s++) {
    if (!hasSegment(s)) continue;
    const chain = [s];
    const extra = splits.get(s);
    if (extra) {
      extra.sort((m, n) => m.t - n.t);
      for (const e of extra) chain.push(e.point);
    }
    chain.push(s + 1);
    const weight = lines[lineOf[s]].weight;
    for (let i = 1; i < chain.length; i++) {
      const a = find(chain[i - 1]);
      const b = find(chain[i]);
      if (a === b) continue;
      const len = Math.hypot(px[a] - px[b], py[a] - py[b]) * mpu;
      const key = Math.min(a, b) * total + Math.max(a, b);
      const known = edges.get(key);
      if (!known || len * weight < known.len * known.weight) edges.set(key, { a, b, len, weight });
    }
  }

  // Number the junctions that ended up with a street, keeping only the largest connected part.
  const group = new Map<number, number>();
  const groupOf = (a: number): number => {
    let g = a;
    while (group.has(g) && group.get(g) !== g) g = group.get(g)!;
    group.set(a, g);
    return g;
  };
  for (const e of edges.values()) {
    const ga = groupOf(e.a);
    const gb = groupOf(e.b);
    if (ga !== gb) group.set(gb, ga);
  }
  let keep = -1;
  if (!options.keepIslands) {
    const sizes = new Map<number, number>();
    let bestSize = 0;
    for (const e of edges.values()) {
      const g = groupOf(e.a);
      const size = (sizes.get(g) ?? 0) + 1;
      sizes.set(g, size);
      if (size > bestSize) {
        bestSize = size;
        keep = g;
      }
    }
  }
  const nodeId = new Map<number, number>();
  const xs: number[] = [];
  const ys: number[] = [];
  const idOf = (point: number): number => {
    let id = nodeId.get(point);
    if (id === undefined) {
      id = xs.length;
      nodeId.set(point, id);
      const m = frame.fromWorld(px[point], py[point]);
      xs.push(m.x);
      ys.push(m.y);
    }
    return id;
  };
  const kept: { a: number; b: number; len: number; weight: number }[] = [];
  for (const e of edges.values()) {
    if (keep !== -1 && groupOf(e.a) !== keep) continue;
    kept.push({ a: idOf(e.a), b: idOf(e.b), len: e.len, weight: e.weight });
  }

  const n = xs.length;
  const adjStart = new Int32Array(n + 1);
  for (const e of kept) {
    adjStart[e.a + 1]++;
    adjStart[e.b + 1]++;
  }
  for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, n);
  const adjTo = new Int32Array(kept.length * 2);
  const adjLen = new Float32Array(kept.length * 2);
  const adjWeight = new Float32Array(kept.length * 2);
  const adjEdge = new Int32Array(kept.length * 2);
  kept.forEach((e, id) => {
    for (const [from, to] of [
      [e.a, e.b],
      [e.b, e.a],
    ]) {
      const slot = fill[from]++;
      adjTo[slot] = to;
      adjLen[slot] = e.len;
      adjWeight[slot] = e.weight;
      adjEdge[slot] = id;
    }
  });
  return new Network(Float64Array.from(xs), Float64Array.from(ys), adjStart, adjTo, adjLen, adjWeight, adjEdge, kept.length);
}
