import { describe, expect, it } from 'vitest';
import type { Pt } from './geo.ts';
import { candidateTransforms, findBetterFits, fitReach, streetGap, streetIndex } from './fit.ts';
import { NO_TRANSFORM, applyTransform, sizeOf } from './polyline.ts';
import { RouteFinder } from './route.ts';
import { closeness } from './score.ts';
import { gridCity } from './testing/city.ts';

const city = gridCity();
const finder = new RouteFinder(city);
const streets = streetIndex(city);
// A square drawn right through the middle of the blocks: as far from streets as it can be.
const offGrid: Pt[] = [
  { x: 450, y: 450 },
  { x: 1050, y: 450 },
  { x: 1050, y: 1050 },
  { x: 450, y: 1050 },
  { x: 450, y: 450 },
];

describe('candidateTransforms', () => {
  it('starts with leaving the drawing alone, and lists each move once', () => {
    const all = candidateTransforms(2000);
    expect(all[0]).toEqual(NO_TRANSFORM);
    expect(new Set(all.map((t) => JSON.stringify(t))).size).toBe(all.length);
  });

  it('never moves a point further than fitReach says', () => {
    const size = sizeOf(offGrid);
    const reach = fitReach(size);
    for (const t of candidateTransforms(size)) {
      applyTransform(offGrid, t).forEach((p, i) => expect(Math.hypot(p.x - offGrid[i].x, p.y - offGrid[i].y)).toBeLessThanOrEqual(reach));
    }
  });
});

describe('streetGap', () => {
  it('is zero on the streets and largest in the middle of a block', () => {
    expect(streetGap(streets, [{ x: 400, y: 400 }, { x: 1000, y: 400 }])).toBeCloseTo(0);
    expect(streetGap(streets, [{ x: 450, y: 450 }, { x: 450.2, y: 450 }])).toBeCloseTo(50, 0);
  });
});

describe('findBetterFits', () => {
  const asDrawn = closeness(offGrid, finder.find(offGrid)!.points).score;
  const fits = findBetterFits(finder, streets, offGrid);

  it('offers three placements, best first', () => {
    expect(fits).toHaveLength(3);
    expect(fits[0].closeness.score).toBeGreaterThanOrEqual(fits[1].closeness.score);
    expect(fits[1].closeness.score).toBeGreaterThanOrEqual(fits[2].closeness.score);
  });

  it('never offers anything worse than leaving the drawing alone', () => {
    expect(fits[0].closeness.score).toBeGreaterThanOrEqual(asDrawn);
  });

  it('slides a drawing from mid-block onto the streets', () => {
    expect(asDrawn).toBeLessThan(80);
    expect(fits[0].closeness.score).toBeGreaterThan(95);
    expect(fits[0].transform).not.toEqual(NO_TRANSFORM);
  });

  it('scores each placement against the moved drawing it returns', () => {
    for (const fit of fits) expect(closeness(fit.drawing, fit.route.points).score).toBe(fit.closeness.score);
  });

  it('reports progress as it goes', () => {
    const seen: number[] = [];
    findBetterFits(finder, streets, offGrid, { shortlist: 4, onProgress: (done, total) => seen.push(done / total) });
    expect(seen).toEqual([0.25, 0.5, 0.75, 1]);
  });
});
