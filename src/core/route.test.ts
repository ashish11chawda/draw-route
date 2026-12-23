import { describe, expect, it } from 'vitest';
import type { Pt } from './geo.ts';
import { RouteFinder, isClosed, spreadFor, stepFor } from './route.ts';
import { gridCity, street } from './testing/city.ts';

const line = (...points: [number, number][]): Pt[] => points.map(([x, y]) => ({ x, y }));
const onStreet = (p: Pt) => Math.min(p.x % 100, 100 - (p.x % 100), p.y % 100, 100 - (p.y % 100)) < 0.01;

describe('RouteFinder', () => {
  const city = gridCity();
  const finder = new RouteFinder(city);

  it('follows a line drawn along a street', () => {
    const route = finder.find(line([200, 500], [1000, 500]))!;
    expect(route.closed).toBe(false);
    expect(route.length).toBeCloseTo(800, 0);
    expect(route.points.every((p) => p.y === 500)).toBe(true);
    expect(route.points[0]).toEqual({ x: 200, y: 500 });
  });

  it('moves a line drawn between streets onto the nearest one', () => {
    const route = finder.find(line([200, 520], [1000, 520]))!;
    expect(route.length).toBeCloseTo(800, 0);
    expect(route.points.every((p) => p.y === 500)).toBe(true);
  });

  it('brings a loop back to where it started', () => {
    const route = finder.find(line([400, 400], [800, 400], [800, 800], [400, 800], [400, 400]))!;
    expect(route.closed).toBe(true);
    expect(route.nodes[0]).toBe(route.nodes[route.nodes.length - 1]);
    expect(route.length).toBeCloseTo(1600, 0);
  });

  it('only ever walks on streets', () => {
    const route = finder.find(line([230, 260], [900, 700], [400, 1300], [230, 260]))!;
    expect(route.points.every(onStreet)).toBe(true);
    // A diagonal through a grid has to zigzag, but not wander: under 1.5 times the drawn length.
    expect(route.length).toBeLessThan(1.5 * (Math.hypot(670, 440) + Math.hypot(500, 600) + Math.hypot(170, 1040)));
  });

  it('gives the same route for the same drawing', () => {
    const drawing = line([230, 260], [900, 700], [400, 1300]);
    expect(finder.find(drawing)!.nodes).toEqual(finder.find(drawing)!.nodes);
  });

  it('does not walk up a dead end just to touch the line', () => {
    // A lane off the street at y = 500 that crosses the drawn line and stops.
    const withLane = gridCity(2000, 100, [street([[450, 500], [450, 560]])]);
    const route = new RouteFinder(withLane).find(line([200, 530], [1000, 530]))!;
    expect(route.points.some((p) => p.x === 450 && p.y > 500)).toBe(false);
    expect(route.length).toBeCloseTo(800, 0);
  });

  it('walks out and back along a stem the drawing really has', () => {
    // A T on its side: along a street, then up a side street and back, then on.
    const route = finder.find(line([200, 500], [600, 500], [600, 200], [600, 500], [1000, 500]))!;
    expect(route.points.some((p) => p.x === 600 && p.y === 200)).toBe(true);
    expect(route.length).toBeCloseTo(800 + 600, 0);
  });

  it('answers null when there are no streets anywhere near', () => {
    expect(finder.find(line([9000, 9000], [9500, 9500]))).toBeNull();
  });

  it('answers null for less than a line', () => {
    expect(finder.find(line([500, 500]))).toBeNull();
  });

  it('skips a stretch with no streets and carries on', () => {
    // The drawing leaves the city for a while and comes back.
    const route = finder.find(line([1500, 1000], [2700, 1000], [2700, 1300], [1500, 1300]))!;
    expect(route).not.toBeNull();
    expect(route.points.every((p) => p.x <= 2000)).toBe(true);
  });
});

describe('isClosed', () => {
  it('sees a loop when the ends meet', () => {
    expect(isClosed(line([0, 0], [500, 0], [500, 500], [10, 10]))).toBe(true);
  });
  it('sees an open line otherwise', () => {
    expect(isClosed(line([0, 0], [500, 0], [500, 500]))).toBe(false);
    expect(isClosed(line([0, 0], [20, 0], [0, 5]))).toBe(false);
  });
});

describe('stepFor', () => {
  it('steers more often on short drawings, within limits', () => {
    expect(stepFor(1000)).toBe(45);
    expect(stepFor(8000)).toBeCloseTo(88.9, 1);
    expect(stepFor(50_000)).toBe(150);
  });
});

describe('spreadFor', () => {
  it('lets a big shape follow streets further from the line than a small one, within limits', () => {
    expect(spreadFor(500)).toBe(25);
    expect(spreadFor(3600)).toBeCloseTo(43.2);
    expect(spreadFor(20_000)).toBe(80);
  });
});
