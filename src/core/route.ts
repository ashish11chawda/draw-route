// Finds a walk on real streets that follows a drawn line.
//
// 1. Points are marked along the drawing, one every `step` metres.
// 2. Each point gets a few nearby junctions the route could pass through.
// 3. One junction is chosen per point so that the whole walk is cheapest. A street costs more
//    the further it lies from the drawing, so the walk hugs the line; and because walking into a
//    side street and back out is paid for twice, the choice avoids it.
// 4. The chosen junctions are joined up. A street already walked costs extra, which avoids
//    doubling back.
// 5. Needless spurs and loops are cut (see detours.ts).
import type { Pt } from './geo.ts';
import { MinHeap } from './heap.ts';
import type { Network } from './network.ts';
import { dist, distToSegment, lengthOf, sizeOf, steerPoints } from './polyline.ts';
import { trimDetours } from './detours.ts';

export interface RouteOptions {
  /** Metres between the points the route is steered through. Default: set from the drawing's length. */
  step?: number;
  /** Metres off the line at which a street costs double. Smaller hugs the line harder. Default: set from the drawing's size. */
  spread?: number;
  /** How many times dearer a street is the second time round. */
  reuseCost?: number;
  /** Cut needless spurs and loops afterwards. On by default. */
  trim?: boolean;
}

export interface Route {
  /** Junction numbers in the network, in walking order. */
  nodes: number[];
  points: Pt[];
  /** Metres. */
  length: number;
  /** True when the drawing ends where it began, so the route does too. */
  closed: boolean;
}

/** How far from the drawing we still look for a street, in metres. */
const MAX_SNAP = 400;
/** How many junctions to consider right by each point along the drawing, at least this far apart. */
const NEAR_CHOICES = 6;
const NEAR_GAP = 10;
/** How many more to consider further out, spread wider, so a through street is always on offer. */
const FAR_CHOICES = 6;
const FAR_GAP = 40;

/** True when a drawing ends near enough to its start to be meant as a loop. */
export function isClosed(drawing: readonly Pt[]): boolean {
  if (drawing.length < 3) return false;
  const total = lengthOf(drawing);
  return total > 300 && dist(drawing[0], drawing[drawing.length - 1]) < Math.max(60, total * 0.04);
}

export function stepFor(drawingLength: number): number {
  return Math.min(150, Math.max(45, drawingLength / 90));
}

/**
 * How far off the line a street may lie before it costs double. A big shape can afford to follow
 * a street 60 m from the line; on a small one that would wreck it.
 */
export function spreadFor(drawingSize: number): number {
  return Math.min(80, Math.max(25, drawingSize * 0.012));
}

interface Stop {
  /** Which point along the drawing this stop is for. */
  sample: number;
  /** The junctions the route could pass through here, and what picking each costs. */
  nodes: number[];
  fee: number[];
  best: number[];
  from: number[];
}

export class RouteFinder {
  private readonly net: Network;
  private readonly cost: Float64Array;
  private readonly stamp: Int32Array;
  private readonly cameFrom: Int32Array;
  private readonly cameBy: Int32Array;
  private readonly used: Uint8Array;
  private readonly heap = new MinHeap();
  private round = 0;
  /** Costs up to this are final after the last search. */
  private settled = Infinity;

  constructor(net: Network) {
    this.net = net;
    this.cost = new Float64Array(net.size);
    this.stamp = new Int32Array(net.size);
    this.cameFrom = new Int32Array(net.size);
    this.cameBy = new Int32Array(net.size);
    this.used = new Uint8Array(net.edgeCount);
  }

  /** The route for a drawing, or null when there are no streets to put it on. */
  find(drawing: readonly Pt[], options: RouteOptions = {}): Route | null {
    const net = this.net;
    if (drawing.length < 2 || net.size === 0) return null;
    const total = lengthOf(drawing);
    const step = options.step ?? stepFor(total);
    const spread = options.spread ?? spreadFor(sizeOf(drawing));
    const reuseCost = options.reuseCost ?? 3;
    const closed = isClosed(drawing);

    const samples = steerPoints(drawing, step);
    if (closed) samples[samples.length - 1] = { ...samples[0] };

    // Stops: the points that have a street anywhere near them.
    const stops: Stop[] = [];
    for (let k = 0; k < samples.length; k++) {
      const stop = this.stopAt(samples, k, step, spread);
      if (stop) stops.push(stop);
    }
    if (stops.length < 2) return null;
    if (closed) {
      // A loop must end on the junction it started from: settle that junction up front.
      const first = stops[0];
      const last = stops[stops.length - 1];
      first.nodes = [first.nodes[0]];
      first.fee = [first.fee[0]];
      last.nodes = [first.nodes[0]];
      last.fee = [0];
    }

    // Cheapest way to reach each choice of each stop.
    stops[0].best = [...stops[0].fee];
    stops[0].from = stops[0].nodes.map(() => -1);
    const chain: Stop[] = [stops[0]];
    for (let s = 1; s < stops.length; s++) {
      const prev = chain[chain.length - 1];
      const next = stops[s];
      if (this.advance(prev, next, samples, step, spread)) chain.push(next);
      // Otherwise no street joins the two: skip this stop and steer for the one after.
    }
    if (chain.length < 2) return null;

    // Read the cheapest choices back from the last stop to the first.
    const picked: number[] = new Array(chain.length);
    const end = chain[chain.length - 1];
    let choice = 0;
    for (let i = 1; i < end.best.length; i++) if (end.best[i] < end.best[choice]) choice = i;
    for (let s = chain.length - 1; s >= 0; s--) {
      picked[s] = chain[s].nodes[choice];
      choice = chain[s].from[choice];
    }

    // Join them up, this time minding the streets already walked.
    this.used.fill(0);
    const nodes = [picked[0]];
    for (let s = 1; s < chain.length; s++) {
      if (picked[s] === picked[s - 1]) continue;
      const offLine = this.offLine(samples, chain[s - 1].sample, chain[s].sample);
      this.search(picked[s - 1], [picked[s]], Infinity, Infinity, samples[chain[s].sample], offLine, spread, reuseCost);
      const leg = [picked[s]];
      for (let node = picked[s]; node !== picked[s - 1]; node = this.cameFrom[node]) {
        this.used[this.cameBy[node]] = 1;
        leg.push(this.cameFrom[node]);
      }
      for (let i = leg.length - 2; i >= 0; i--) nodes.push(leg[i]);
    }
    if (nodes.length < 2) return null;

    const kept =
      options.trim === false ? nodes : trimDetours(net, nodes, drawing, { maxLoop: total * 0.2 });
    const points = kept.map((node) => ({ x: net.x[node], y: net.y[node] }));
    return { nodes: kept, points, length: lengthOf(points), closed };
  }

  /** The junctions worth considering at sample k: the nearest, and others spread around it. */
  private stopAt(samples: readonly Pt[], k: number, step: number, spread: number): Stop | null {
    const net = this.net;
    const p = samples[k];
    const nearest = net.distanceToNearest(p.x, p.y, MAX_SNAP);
    if (nearest >= MAX_SNAP) return null;
    const found: { node: number; d: number }[] = [];
    net.within(p.x, p.y, Math.min(MAX_SNAP, Math.max(step * 1.5, nearest + 60)), (node, d) => found.push({ node, d }));
    found.sort((a, b) => a.d - b.d || a.node - b.node);
    const nodes: number[] = [];
    const fee: number[] = [];
    for (const f of found) {
      const gap = nodes.length < NEAR_CHOICES ? NEAR_GAP : FAR_GAP;
      if (nodes.some((other) => Math.hypot(net.x[other] - net.x[f.node], net.y[other] - net.y[f.node]) < gap)) continue;
      nodes.push(f.node);
      // Passing the point at a distance is priced like walking the gap once, at the going rate
      // for streets off the line. So a side street that only leads to the point, and has to be
      // walked twice, never beats a street that passes by; yet a tip the drawing really has is
      // worth walking to, because stopping far short of it costs more than the walk.
      fee.push(f.d + f.d ** 3 / (3 * spread * spread));
      if (nodes.length === NEAR_CHOICES + FAR_CHOICES) break;
    }
    return { sample: k, nodes, fee, best: [], from: [] };
  }

  /** Works out the cheapest way to each choice of `next`, coming from the choices of `prev`. */
  private advance(prev: Stop, next: Stop, samples: readonly Pt[], step: number, spread: number): boolean {
    const target = samples[next.sample];
    const offLine = this.offLine(samples, prev.sample, next.sample);
    next.best = next.nodes.map(() => Infinity);
    next.from = next.nodes.map(() => -1);
    const gap = dist(samples[prev.sample], target);
    // Try the cheapest starting choice first: what it finds lets the other searches stop early.
    const order = prev.nodes.map((_, i) => i).sort((a, b) => prev.best[a] - prev.best[b]);
    // First look nearby; only if nothing joins up (a river, a railway, a campus in the way) look everywhere.
    for (const reach of [gap + step * 3 + 120, Infinity]) {
      // A leg dearer than walking it 100 m off the line is not worth having.
      const budget = reach === Infinity ? Infinity : (gap + step * 2) * 12;
      for (const a of order) {
        if (prev.best[a] === Infinity) continue;
        if (reach === Infinity && a !== order[0]) continue;
        // Past this cost, this start can no longer improve on any choice.
        let worst = 0;
        for (const c of next.best) worst = Math.max(worst, c);
        this.search(prev.nodes[a], next.nodes, reach, Math.min(budget, worst - prev.best[a]), target, offLine, spread, 1);
        for (let b = 0; b < next.nodes.length; b++) {
          const node = next.nodes[b];
          if (this.stamp[node] !== this.round || this.cost[node] > this.settled) continue;
          const total = prev.best[a] + this.cost[node] + next.fee[b];
          if (total < next.best[b]) {
            next.best[b] = total;
            next.from[b] = a;
          }
        }
      }
      if (next.best.some((c) => c < Infinity)) return true;
    }
    return false;
  }

  /**
   * Distance from a point to the stretch of drawing between two samples (and a little either
   * side). Only that stretch counts, so the route can't hop across the shape to another part.
   */
  private offLine(samples: readonly Pt[], fromSample: number, toSample: number): (x: number, y: number) => number {
    const w0 = Math.max(0, fromSample - 1);
    const w1 = Math.min(samples.length - 1, toSample + 1);
    return (x, y) => {
      let best = Infinity;
      for (let i = w0; i < w1; i++) {
        const d = distToSegment(x, y, samples[i].x, samples[i].y, samples[i + 1].x, samples[i + 1].y);
        if (d < best) best = d;
      }
      return best;
    };
  }

  /**
   * Cheapest walks from `from`, stopping once every junction in `ends` has its answer or the
   * walks get dearer than `budget`. Afterwards `cost[node]` is final for any node whose `stamp`
   * equals `round` and whose cost is no more than `settled`; cameFrom / cameBy lead back to `from`.
   */
  private search(
    from: number,
    ends: readonly number[],
    reach: number,
    budget: number,
    target: Pt,
    offLine: (x: number, y: number) => number,
    spread: number,
    reuseCost: number,
  ): void {
    const net = this.net;
    const { cost, stamp, cameFrom, cameBy, heap, used } = this;
    const round = ++this.round;
    heap.clear();
    cost[from] = 0;
    stamp[from] = round;
    heap.push(from, 0);
    let waiting = ends.length;
    this.settled = Infinity;
    while (heap.size) {
      const c = heap.peekCost();
      if (c > budget) {
        this.settled = budget;
        break;
      }
      const node = heap.pop();
      if (c > cost[node]) continue;
      if (ends.includes(node) && --waiting === 0) {
        this.settled = c;
        break;
      }
      const nx = net.x[node];
      const ny = net.y[node];
      for (let i = net.adjStart[node]; i < net.adjStart[node + 1]; i++) {
        const to = net.adjTo[i];
        const tx = net.x[to];
        const ty = net.y[to];
        if (reach !== Infinity && Math.hypot(tx - target.x, ty - target.y) > reach) continue;
        const off = Math.min(offLine((nx + tx) / 2, (ny + ty) / 2) / spread, 8);
        let edgeCost = net.adjLen[i] * net.adjWeight[i] * (1 + off * off);
        if (reuseCost !== 1 && used[net.adjEdge[i]]) edgeCost *= reuseCost;
        const next = c + edgeCost;
        if (stamp[to] !== round || next < cost[to]) {
          cost[to] = next;
          stamp[to] = round;
          cameFrom[to] = node;
          cameBy[to] = net.adjEdge[i];
          heap.push(to, next);
        }
      }
    }
  }
}
