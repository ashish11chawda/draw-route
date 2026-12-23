import { describe, expect, it } from 'vitest';
import type { Pt } from './geo.ts';
import { trimDetours } from './detours.ts';
import { gridCity } from './testing/city.ts';

const city = gridCity();
const at = (x: number, y: number) => city.nearest(x, y, 1);
const walk = (...points: [number, number][]) => points.map(([x, y]) => at(x, y));
const line = (...points: [number, number][]): Pt[] => points.map(([x, y]) => ({ x, y }));
const options = { maxLoop: 1000 };

describe('trimDetours', () => {
  const alongStreet = line([200, 500], [1000, 500]);

  it('cuts a spur the drawing never asked for', () => {
    const route = walk([200, 500], [300, 500], [400, 500], [400, 400], [400, 300], [400, 400], [400, 500], [500, 500]);
    expect(trimDetours(city, route, alongStreet, options)).toEqual(walk([200, 500], [300, 500], [400, 500], [500, 500]));
  });

  it('keeps a spur the drawing does go along', () => {
    const drawing = line([200, 500], [400, 500], [400, 300], [400, 500], [600, 500]);
    const route = walk([200, 500], [300, 500], [400, 500], [400, 400], [400, 300], [400, 400], [400, 500], [500, 500], [600, 500]);
    expect(trimDetours(city, route, drawing, options)).toEqual(route);
  });

  it('keeps a long arm of a big shape even when the only street for it runs a block to the side', () => {
    // A 1.4 km arm. The route has to take the street 100 m east of it, there and back. The very
    // end may be shortened, but cutting must not run on up the arm: that would leave most of it
    // with no route anywhere near.
    const drawing = line([200, 200], [1000, 200], [1000, 1600], [1000, 200], [1800, 200]);
    const down: [number, number][] = [];
    for (let y = 300; y <= 1600; y += 100) down.push([1100, y]);
    const along = (from: number, to: number): [number, number][] => {
      const points: [number, number][] = [];
      for (let x = from; x <= to; x += 100) points.push([x, 200]);
      return points;
    };
    const route = walk(...along(200, 1100), ...down, ...[...down].reverse().slice(1), ...along(1100, 1800));
    const trimmed = trimDetours(city, route, drawing, { maxLoop: 5000 });
    const reach = Math.max(...trimmed.map((node) => city.y[node]));
    expect(reach).toBeGreaterThanOrEqual(1300);
    expect(trimmed[0]).toBe(route[0]);
    expect(trimmed[trimmed.length - 1]).toBe(route[route.length - 1]);
  });

  it('cuts a needless loop round a block', () => {
    const route = walk([200, 500], [300, 500], [300, 400], [400, 400], [400, 500], [300, 500], [400, 500], [500, 500]);
    const trimmed = trimDetours(city, route, alongStreet, options);
    expect(trimmed.every((node) => city.y[node] === 500)).toBe(true);
    expect(trimmed[0]).toBe(at(200, 500));
    expect(trimmed[trimmed.length - 1]).toBe(at(500, 500));
  });

  it('keeps the loop that is the shape itself', () => {
    const square = line([400, 400], [600, 400], [600, 600], [400, 600], [400, 400]);
    const route = walk([400, 400], [500, 400], [600, 400], [600, 500], [600, 600], [500, 600], [400, 600], [400, 500], [400, 400]);
    expect(trimDetours(city, route, square, { maxLoop: 160 })).toEqual(route);
    // Even when allowed to cut loops this long, the drawing needs it.
    expect(trimDetours(city, route, square, { maxLoop: 5000 })).toEqual(route);
  });

  it('cuts a spur that straddles the start of a loop', () => {
    const square = line([400, 400], [600, 400], [600, 600], [400, 600], [400, 400]);
    const route = walk([400, 300], [400, 400], [500, 400], [600, 400], [600, 500], [600, 600], [500, 600], [400, 600], [400, 500], [400, 400], [400, 300]);
    const trimmed = trimDetours(city, route, square, options);
    expect(trimmed[0]).toBe(at(400, 400));
    expect(trimmed[trimmed.length - 1]).toBe(at(400, 400));
    expect(trimmed).toHaveLength(9);
  });

  it('leaves a route with no detours alone', () => {
    const route = walk([200, 500], [300, 500], [400, 500]);
    expect(trimDetours(city, route, alongStreet, options)).toEqual(route);
  });
});
