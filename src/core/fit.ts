// "Find a better fit": nudges, turns and resizes the drawing to where the streets suit it better.
import type { Pt } from './geo.ts';
import type { Network } from './network.ts';
import { NO_TRANSFORM, SegmentIndex, applyTransform, resample, sizeOf, type Transform } from './polyline.ts';
import type { Route, RouteFinder } from './route.ts';
import { closeness, type Closeness } from './score.ts';

export interface Fit {
  transform: Transform;
  drawing: Pt[];
  route: Route;
  closeness: Closeness;
}

/** Every street of the network, for asking "how far is this point from a street?". */
export function streetIndex(net: Network): SegmentIndex {
  const index = new SegmentIndex(60);
  for (let node = 0; node < net.size; node++) {
    for (let i = net.adjStart[node]; i < net.adjStart[node + 1]; i++) {
      const to = net.adjTo[i];
      if (to > node) index.add(net.x[node], net.y[node], net.x[to], net.y[to]);
    }
  }
  return index;
}

/** The small moves worth trying for a drawing of this size. The first is "leave it alone". */
export function candidateTransforms(size: number): Transform[] {
  const shift = Math.min(120, Math.max(25, size * 0.03));
  const out: Transform[] = [NO_TRANSFORM];
  for (const scale of [1, 0.9, 1.1]) {
    for (const turn of [0, -6, 6, -12, 12]) {
      for (let ix = -2; ix <= 2; ix++) {
        for (let iy = -2; iy <= 2; iy++) {
          if (scale === 1 && turn === 0 && ix === 0 && iy === 0) continue;
          out.push({ dx: ix * shift, dy: iy * shift, turn, scale });
        }
      }
    }
  }
  return out;
}

/** The furthest any candidate moves a point of the drawing, in metres. */
export function fitReach(size: number): number {
  const shift = Math.min(120, Math.max(25, size * 0.03));
  // Two shifts each way, plus what a 10% resize and a 12 degree turn do at the rim of the shape.
  return 2 * shift * Math.SQRT2 + (size / 2) * (0.1 + 0.21);
}

/** A cheap guess at how well a placement will do: the average distance from the line to any street. */
export function streetGap(streets: SegmentIndex, pts: readonly Pt[]): number {
  const samples = resample(pts, 25);
  let sum = 0;
  for (const s of samples) sum += streets.distance(s.x, s.y, 200);
  return sum / samples.length;
}

/**
 * Tries the candidate moves and returns the best `want` by closeness, best first.
 * Every move gets the cheap guess; only the most promising get a full route.
 */
export function findBetterFits(
  finder: RouteFinder,
  streets: SegmentIndex,
  drawing: readonly Pt[],
  options: { want?: number; shortlist?: number; onProgress?: (done: number, total: number) => void } = {},
): Fit[] {
  const want = options.want ?? 3;
  const shortlist = options.shortlist ?? 12;
  const size = sizeOf(drawing);
  const guesses = candidateTransforms(size).map((transform) => {
    const moved = applyTransform(drawing, transform);
    // Judge the gap against the size of the resized shape, or shrinking would always look better.
    return { transform, moved, guess: streetGap(streets, moved) / transform.scale };
  });
  const [original, ...others] = guesses;
  others.sort((a, b) => a.guess - b.guess);
  const tryOut = [original, ...others.slice(0, shortlist - 1)];

  const fits: Fit[] = [];
  tryOut.forEach((candidate, i) => {
    const route = finder.find(candidate.moved);
    if (route) fits.push({ transform: candidate.transform, drawing: candidate.moved, route, closeness: closeness(candidate.moved, route.points) });
    options.onProgress?.(i + 1, tryOut.length);
  });
  fits.sort((a, b) => b.closeness.score - a.closeness.score || a.closeness.missed + a.closeness.strayed - (b.closeness.missed + b.closeness.strayed));

  // Two placements a few metres apart often give the very same walk: offer each walk once.
  const seen = new Set<string>();
  const best: Fit[] = [];
  for (const fit of fits) {
    const signature = fit.route.nodes.join(' ');
    if (seen.has(signature)) continue;
    seen.add(signature);
    best.push(fit);
    if (best.length === want) break;
  }
  return best;
}
