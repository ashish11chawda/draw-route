import { describe, expect, it } from 'vitest';
import type { Pt } from './geo.ts';
import { NO_TRANSFORM, SegmentIndex, applyTransform, distToSegment, lengthOf, resample, simplify, sizeOf, steerPoints } from './polyline.ts';

const L: Pt[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }];

describe('lengthOf and sizeOf', () => {
  it('adds up the pieces', () => expect(lengthOf(L)).toBe(150));
  it('measures a shape by the diagonal of its box', () => expect(sizeOf([{ x: 0, y: 0 }, { x: 30, y: 40 }])).toBe(50));
});

describe('resample', () => {
  it('spaces points evenly and keeps both ends', () => {
    const pts = resample(L, 50);
    expect(pts).toHaveLength(4);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[1].x).toBeCloseTo(50);
    expect(pts[2]).toEqual({ x: 100, y: 0 });
    expect(pts[3]).toEqual({ x: 100, y: 50 });
  });

  it('never returns fewer than the two ends', () => {
    expect(resample(L, 10_000)).toHaveLength(2);
  });

  it('copes with a single point', () => {
    expect(resample([{ x: 5, y: 5 }], 10)).toEqual([{ x: 5, y: 5 }]);
  });
});

describe('steerPoints', () => {
  it('always includes a sharp corner, wherever the even spacing falls', () => {
    const tip: Pt[] = [{ x: 0, y: 0 }, { x: 0, y: -310 }, { x: 100, y: 0 }];
    expect(resample(tip, 45).some((p) => p.y === -310)).toBe(false);
    expect(steerPoints(tip, 45).some((p) => p.y === -310)).toBe(true);
  });

  it('spaces the points evenly along a gentle curve', () => {
    const arc: Pt[] = [];
    for (let i = 0; i <= 90; i++) arc.push({ x: 500 * Math.cos((i * Math.PI) / 180), y: 500 * Math.sin((i * Math.PI) / 180) });
    const pts = steerPoints(arc, 50);
    expect(pts.length).toBeGreaterThan(14);
    expect(pts.length).toBeLessThan(18);
    expect(pts[0].x).toBeCloseTo(500);
    expect(pts[pts.length - 1].y).toBeCloseTo(500);
  });

  it('does not mistake a shaky hand for corners', () => {
    const shaky: Pt[] = [];
    for (let i = 0; i <= 100; i++) shaky.push({ x: i * 10, y: i % 2 ? 2 : -2 });
    expect(steerPoints(shaky, 100)).toHaveLength(11);
  });
});

describe('simplify', () => {
  it('drops points on a straight run and keeps corners', () => {
    const pts = simplify([{ x: 0, y: 0 }, { x: 50, y: 0.2 }, { x: 100, y: 0 }, { x: 100, y: 50 }], 1);
    expect(pts).toEqual(L);
  });
});

describe('applyTransform', () => {
  it('leaves a shape alone when asked to do nothing', () => {
    applyTransform(L, NO_TRANSFORM).forEach((p, i) => {
      expect(p.x).toBeCloseTo(L[i].x);
      expect(p.y).toBeCloseTo(L[i].y);
    });
  });

  it('moves, turns and resizes about the centre of the shape', () => {
    const square: Pt[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const moved = applyTransform(square, { dx: 10, dy: -5, turn: 90, scale: 2 });
    // The top-left corner turns clockwise to the top right, twice as far from the centre.
    expect(moved[0].x).toBeCloseTo(160);
    expect(moved[0].y).toBeCloseTo(-55);
  });
});

describe('SegmentIndex', () => {
  it('agrees with checking every segment', () => {
    const line: Pt[] = [];
    for (let i = 0; i < 200; i++) line.push({ x: i * 37, y: Math.sin(i) * 400 });
    const index = SegmentIndex.ofLine(line, 60);
    for (const [x, y] of [[10, 10], [3000, -350], [5000, 900], [7400, 0]]) {
      let brute = Infinity;
      for (let i = 1; i < line.length; i++) brute = Math.min(brute, distToSegment(x, y, line[i - 1].x, line[i - 1].y, line[i].x, line[i].y));
      expect(index.distance(x, y, 2000)).toBeCloseTo(brute);
    }
  });

  it('answers the limit when nothing is within it', () => {
    expect(SegmentIndex.ofLine(L, 60).distance(5000, 5000, 300)).toBe(300);
  });

  it('can leave segments out', () => {
    const index = SegmentIndex.ofLine(L, 60);
    expect(index.distance(50, 5, 500)).toBe(5);
    expect(index.distance(50, 5, 500, (segment) => segment === 0)).toBe(50);
  });
});
