// "How close is it": compares the route with the drawing, both ways round.
import type { Pt } from './geo.ts';
import { SegmentIndex, resample, sizeOf } from './polyline.ts';

export interface Closeness {
  /** 0 to 100. 100 would be a route exactly on the line. */
  score: number;
  /** Average metres from the drawing to the route: high when parts of the drawing were missed. */
  missed: number;
  /** Average metres from the route to the drawing: high when the route strays or grows spurs. */
  strayed: number;
}

/** Beyond this many metres, "far from the line" stops getting worse. Scales with the shape. */
export function farFor(size: number): number {
  return Math.max(200, size * 0.25);
}

export function closeness(drawing: readonly Pt[], route: readonly Pt[]): Closeness {
  const size = sizeOf(drawing);
  const cap = farFor(size);
  const missed = meanGap(drawing, route, cap);
  const strayed = meanGap(route, drawing, cap);
  return { score: scoreFor((missed + strayed) / 2, size), missed, strayed };
}

/**
 * Turns an average gap into a score. The gap is judged against the size of the shape:
 * 30 m off matters on a 1 km heart and is invisible on a 5 km one.
 */
export function scoreFor(gap: number, size: number): number {
  if (size <= 0) return 0;
  return Math.round(100 * Math.exp(-gap / (size * 0.04)));
}

/** Average distance from points along `from` to the line `to`, each capped at `cap`. */
export function meanGap(from: readonly Pt[], to: readonly Pt[], cap: number): number {
  if (from.length === 0 || to.length === 0) return cap;
  const index = SegmentIndex.ofLine(to, 60);
  const samples = resample(from, 15);
  let sum = 0;
  for (const s of samples) sum += index.distance(s.x, s.y, cap);
  return sum / samples.length;
}

export function scoreLabel(score: number): string {
  if (score >= 80) return 'Very close';
  if (score >= 65) return 'Close';
  if (score >= 50) return 'Rough';
  return 'Hard to recognise';
}
