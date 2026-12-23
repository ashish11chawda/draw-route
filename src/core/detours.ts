// Cuts needless detours: dead-end spurs (up a street and straight back down it) and small loops
// (round a block and back to the same corner).
//
// A detour is judged the way the closeness score judges the whole route. It earns its keep by
// bringing the route nearer to parts of the drawing; it costs by being walked away from the
// drawing, and by its sheer length. A stem the drawing really has (the bar of an A, the bowl of
// a B) earns far more than it costs and stays. A dead end the route only entered to get near a
// point costs more than it earns and goes.
import type { Pt } from './geo.ts';
import type { Network } from './network.ts';
import { SegmentIndex, resample, sizeOf } from './polyline.ts';
import { farFor } from './score.ts';

const SAMPLE_GAP = 12;

export interface TrimOptions {
  /** Loops longer than this many metres are never cut. Keeps the shape itself safe. */
  maxLoop: number;
  /** A detour must improve the fit by this many metres, on average along itself, to be worth walking. */
  slack?: number;
}

export function trimDetours(net: Network, nodes: readonly number[], drawing: readonly Pt[], options: TrimOptions): number[] {
  if (nodes.length < 3) return [...nodes];
  const { maxLoop } = options;
  const slack = options.slack ?? 15;
  const far = farFor(sizeOf(drawing));
  const n = net.size;
  const pairKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);

  // The streets the route walks, each once, and how many times it walks them.
  const streets = new SegmentIndex(60);
  const streetOf = new Map<number, number>();
  const walks: number[] = [];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    if (a === b) continue;
    const key = pairKey(a, b);
    let street = streetOf.get(key);
    if (street === undefined) {
      street = streets.add(net.x[a], net.y[a], net.x[b], net.y[b]);
      streetOf.set(key, street);
      walks.push(0);
    }
    walks[street]++;
  }
  const unwalked = (street: number) => walks[street] === 0;

  // Points along the drawing. For each: how far the route is, and which street is the nearest.
  const samples = resample(drawing, SAMPLE_GAP);
  const gap = new Float64Array(samples.length);
  const nearestStreet = new Int32Array(samples.length);
  const samplesBy = new Map<number, number[]>();
  const assign = (sample: number, distance: number, street: number) => {
    gap[sample] = distance;
    nearestStreet[sample] = street;
    if (street === -1) return;
    const list = samplesBy.get(street);
    if (list) list.push(sample);
    else samplesBy.set(street, [sample]);
  };
  samples.forEach((s, i) => assign(i, streets.distance(s.x, s.y, far), streets.found));
  const line = SegmentIndex.ofLine(drawing, 60);

  /** Tries to drop the walk through `loop` (a list of junctions that returns to where it began). */
  const cut = (loop: readonly number[]): boolean => {
    // What walking it costs: its length, and how far from the drawing it is walked.
    let length = 0;
    let cost = 0;
    for (let i = 1; i < loop.length; i++) {
      const ax = net.x[loop[i - 1]];
      const ay = net.y[loop[i - 1]];
      const bx = net.x[loop[i]];
      const by = net.y[loop[i]];
      const len = Math.hypot(ax - bx, ay - by);
      length += len;
      if (length > maxLoop) return false;
      cost += len * (line.distance((ax + bx) / 2, (ay + by) / 2, far) + slack);
    }

    // What it earns: how much nearer the drawing's points are to the route with it than without.
    // Only points whose nearest street would disappear can be affected.
    const loopStreets: number[] = [];
    for (let i = 1; i < loop.length; i++) loopStreets.push(streetOf.get(pairKey(loop[i - 1], loop[i]))!);
    for (const street of loopStreets) walks[street]--;
    const affected: number[] = [];
    const moved: number[] = [];
    const movedTo: number[] = [];
    let gain = 0;
    for (const street of new Set(loopStreets)) {
      if (walks[street] > 0) continue;
      for (const sample of samplesBy.get(street) ?? []) {
        if (nearestStreet[sample] !== street) continue;
        const without = streets.distance(samples[sample].x, samples[sample].y, far, unwalked);
        gain += (without - gap[sample]) * SAMPLE_GAP;
        if (gain > cost) {
          for (const s of loopStreets) walks[s]++;
          return false;
        }
        affected.push(sample);
        moved.push(without);
        movedTo.push(streets.found);
      }
    }
    affected.forEach((sample, i) => assign(sample, moved[i], movedTo[i]));
    return true;
  };

  // Walk the route. Each time it comes back to a junction it has been to, try cutting the walk
  // in between.
  const out: number[] = [];
  const lastAt = new Map<number, number>();
  for (const node of nodes) {
    const top = out.length - 1;
    if (top >= 0 && out[top] === node) continue;
    const before = lastAt.get(node);
    if (before !== undefined && cut([...out.slice(before), node])) {
      for (let i = before + 1; i <= top; i++) if (lastAt.get(out[i]) === i) lastAt.delete(out[i]);
      out.length = before + 1;
      continue;
    }
    out.push(node);
    lastAt.set(node, out.length - 1);
  }
  // A loop can also have a spur across its own start.
  while (out.length > 4 && out[0] === out[out.length - 1] && out[1] === out[out.length - 2] && cut([out[1], out[0], out[1]])) {
    out.shift();
    out.pop();
  }
  return out;
}
