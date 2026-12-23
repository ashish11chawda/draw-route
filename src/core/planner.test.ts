import { describe, expect, it } from 'vitest';
import { Frame, TILE_EXTENT, worldToLonLat, type LonLat } from './geo.ts';
import { PlanError, Planner, type TileSource } from './planner.ts';
import { encodeTile, gridTile } from './testing/city.ts';
import { decodeTile } from './tiles.ts';

// A city where every tile holds the same grid of streets, one every 256 tile units (about 150 m).
const TILE = { x: 11723, y: 7596 };
const grid = gridTile();
const loaded: string[] = [];
const everywhereAGrid: TileSource = {
  async load(tile) {
    loaded.push(`${tile.x}/${tile.y}`);
    return grid;
  },
};
/** A place inside the test tile, given in tile units. */
const at = (x: number, y: number): LonLat => worldToLonLat(TILE.x * TILE_EXTENT + x, TILE.y * TILE_EXTENT + y);
const squareOnStreets = [at(1024, 1024), at(3072, 1024), at(3072, 3072), at(1024, 3072), at(1024, 1024)];

describe('decodeTile', () => {
  it('reads walkable streets and leaves the rest', () => {
    const lines = decodeTile(
      encodeTile([
        { type: 2, props: { class: 'minor' }, points: [[0, 0], [100, 0]] },
        { type: 2, props: { class: 'motorway' }, points: [[0, 50], [100, 50]] },
        { type: 2, props: { class: 'primary', brunnel: 'bridge', layer: 1 }, points: [[0, 80], [100, 80]] },
        { type: 3, props: { class: 'path' }, points: [[0, 0], [10, 0], [10, 10], [0, 0]] },
      ]),
      TILE,
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ level: 0, weight: 1, xs: [TILE.x * TILE_EXTENT, TILE.x * TILE_EXTENT + 100] });
    expect(lines[1].level).toBe(1);
  });

  it('cuts off the strip a tile carries beyond its own edge', () => {
    const [line] = decodeTile(encodeTile([{ type: 2, props: { class: 'minor' }, points: [[-64, 10], [4160, 10]] }]), TILE);
    expect(line.xs).toEqual([TILE.x * TILE_EXTENT, (TILE.x + 1) * TILE_EXTENT]);
  });

  it('answers nothing for a tile with no street layer', () => {
    expect(decodeTile(encodeTile([{ type: 2, props: { class: 'minor' }, points: [[0, 0], [9, 9]] }], 'water'), TILE)).toEqual([]);
  });
});

describe('Planner', () => {
  it('plans a loop on streets from tiles alone', async () => {
    const plan = await new Planner(everywhereAGrid).plan(squareOnStreets);
    const frame = Frame.around(...at(2048, 2048));
    expect(plan.closed).toBe(true);
    expect(plan.score).toBeGreaterThan(97);
    expect(plan.routeMetres).toBeCloseTo(plan.drawingMetres, -1);
    expect(plan.routeMetres).toBeCloseTo(4 * 2048 * frame.metresPerUnit, -1);
    expect(plan.route[0]).toEqual(plan.route[plan.route.length - 1]);
    expect(plan.route[0][0]).toBeCloseTo(squareOnStreets[0][0], 5);
    expect(plan.route[0][1]).toBeCloseTo(squareOnStreets[0][1], 5);
  });

  it('walks across tile edges as if they were not there', async () => {
    const acrossFour = [at(3072, 3072), at(5120, 3072), at(5120, 5120), at(3072, 5120), at(3072, 3072)];
    const plan = await new Planner(everywhereAGrid).plan(acrossFour);
    expect(plan.score).toBeGreaterThan(97);
    expect(plan.routeMetres).toBeCloseTo(plan.drawingMetres, -1);
  });

  it('loads each tile once, however many routes are asked for', async () => {
    loaded.length = 0;
    const planner = new Planner(everywhereAGrid);
    await planner.plan(squareOnStreets);
    const first = loaded.length;
    await planner.plan(squareOnStreets);
    await planner.betterFits(squareOnStreets);
    expect(first).toBeGreaterThan(0);
    expect(loaded).toHaveLength(first);
    expect(new Set(loaded).size).toBe(first);
  });

  it('offers better fits for a drawing between the streets, best first', async () => {
    const between = [at(1152, 1152), at(3200, 1152), at(3200, 3200), at(1152, 3200), at(1152, 1152)];
    const planner = new Planner(everywhereAGrid);
    const asDrawn = await planner.plan(between);
    const progress: number[] = [];
    const fits = await planner.betterFits(between, (done, total) => progress.push(done / total));
    expect(fits.length).toBeGreaterThan(0);
    expect(fits[0].score).toBeGreaterThan(asDrawn.score);
    expect(fits[0].score).toBeGreaterThanOrEqual(fits[fits.length - 1].score);
    expect(progress[progress.length - 1]).toBe(1);
  });

  const problem = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      return error instanceof PlanError ? error.problem : `unexpected: ${error}`;
    }
    return 'no error';
  };

  it('refuses a drawing too short to route', async () => {
    expect(await problem(new Planner(everywhereAGrid).plan([at(1000, 1000), at(1010, 1000)]))).toBe('too-short');
    expect(await problem(new Planner(everywhereAGrid).plan([at(1000, 1000)]))).toBe('too-short');
  });

  it('refuses a drawing that covers too much ground', async () => {
    expect(await problem(new Planner(everywhereAGrid).plan([[77.2, 12.8], [77.9, 13.2]]))).toBe('too-big');
  });

  it('says so when there are no streets', async () => {
    const empty: TileSource = { load: async () => new Uint8Array() };
    expect(await problem(new Planner(empty).plan(squareOnStreets))).toBe('no-streets');
  });

  it('says so when the map data cannot be loaded, and tries again next time', async () => {
    let online = false;
    const flaky: TileSource = {
      load: async () => {
        if (!online) throw new Error('offline');
        return grid;
      },
    };
    const planner = new Planner(flaky);
    expect(await problem(planner.plan(squareOnStreets))).toBe('no-map-data');
    online = true;
    expect((await planner.plan(squareOnStreets)).score).toBeGreaterThan(97);
  });
});
