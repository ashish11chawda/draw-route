import { describe, expect, it } from 'vitest';
import { hasLetter, heart, letterCount, star, word, type UnitPoint } from './shapes.ts';

const inUnitBox = (pts: UnitPoint[]) => pts.every(([x, y]) => x >= -1e-9 && x <= 1 + 1e-9 && y >= -1e-9 && y <= 1.07);
const closed = (pts: UnitPoint[]) => Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9;

describe('ready-made shapes', () => {
  it('draws a heart that fills its box and closes', () => {
    const pts = heart();
    expect(inUnitBox(pts)).toBe(true);
    expect(closed(pts)).toBe(true);
    expect(Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))).toBeCloseTo(1);
    // The point of the heart is at the bottom.
    const lowest = pts.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(lowest[0]).toBeCloseTo(0.5);
  });

  it('draws a five-pointed star that closes', () => {
    const pts = star();
    expect(pts).toHaveLength(11);
    expect(inUnitBox(pts)).toBe(true);
    expect(closed(pts)).toBe(true);
  });
});

describe('letters', () => {
  it('has every letter from A to Z', () => {
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') expect(hasLetter(letter)).toBe(true);
    expect(hasLetter('a')).toBe(true);
    expect(hasLetter('?')).toBe(false);
  });

  it('starts and ends every letter on the baseline, so words join up along the ground', () => {
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const pts = word(letter);
      const baseline = Math.max(...word('L').map((p) => p[1]));
      // Letters with a rounded foot start one notch up from the baseline.
      expect(pts[0][1], `${letter} starts low`).toBeGreaterThan(baseline - 0.17);
      expect(pts[pts.length - 1][1], `${letter} ends low`).toBeGreaterThan(baseline - 0.17);
    }
  });

  it('lays a word out left to right inside the box', () => {
    const pts = word('HI');
    expect(inUnitBox(pts)).toBe(true);
    const h = word('H').length;
    expect(Math.max(...pts.slice(0, h).map((p) => p[0]))).toBeLessThan(Math.min(...pts.slice(h).map((p) => p[0])));
  });

  it('skips what it cannot draw', () => {
    expect(word('a-b')).toEqual(word('AB'));
    expect(word('123')).toEqual([]);
    expect(letterCount('Hi, Pune!')).toBe(6);
  });
});
