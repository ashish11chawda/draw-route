import { describe, expect, it } from 'vitest';
import type { Pt } from './geo.ts';
import { closeness, meanGap, scoreFor, scoreLabel } from './score.ts';

const square = (offset = 0): Pt[] => [
  { x: offset, y: offset },
  { x: 1000 + offset, y: offset },
  { x: 1000 + offset, y: 1000 + offset },
  { x: offset, y: 1000 + offset },
  { x: offset, y: offset },
];

describe('closeness', () => {
  it('gives 100 to a route exactly on the drawing', () => {
    const result = closeness(square(), square());
    expect(result.score).toBe(100);
    expect(result.missed).toBeCloseTo(0);
    expect(result.strayed).toBeCloseTo(0);
  });

  it('falls as the route moves away', () => {
    const near = closeness(square(), square(20)).score;
    const far = closeness(square(), square(120)).score;
    expect(near).toBeLessThan(100);
    expect(far).toBeLessThan(near);
  });

  it('counts a missed part of the drawing as missed, not strayed', () => {
    const half: Pt[] = square().slice(0, 3);
    const result = closeness(square(), half);
    expect(result.strayed).toBeCloseTo(0);
    expect(result.missed).toBeGreaterThan(100);
  });

  it('counts a spur off the route as strayed, not missed', () => {
    const withSpur: Pt[] = [...square().slice(0, 2), { x: 1400, y: 0 }, { x: 1000, y: 0 }, ...square().slice(2)];
    const result = closeness(square(), withSpur);
    expect(result.missed).toBeCloseTo(0);
    expect(result.strayed).toBeGreaterThan(10);
  });
});

describe('scoreFor', () => {
  it('judges the gap against the size of the shape', () => {
    expect(scoreFor(30, 1000)).toBeLessThan(scoreFor(30, 5000));
    expect(scoreFor(0, 1000)).toBe(100);
    expect(scoreFor(50, 0)).toBe(0);
  });
});

describe('meanGap', () => {
  it('caps how much one far point can count', () => {
    expect(meanGap([{ x: 0, y: 0 }], [{ x: 9000, y: 0 }, { x: 9100, y: 0 }], 250)).toBe(250);
  });
});

describe('scoreLabel', () => {
  it('puts a score into words', () => {
    expect(scoreLabel(90)).toBe('Very close');
    expect(scoreLabel(70)).toBe('Close');
    expect(scoreLabel(55)).toBe('Rough');
    expect(scoreLabel(20)).toBe('Hard to recognise');
  });
});
