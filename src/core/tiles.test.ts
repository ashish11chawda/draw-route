import { describe, expect, it } from 'vitest';
import { clipToTile, levelOf, tilesCovering, walkWeight } from './tiles.ts';

describe('walkWeight', () => {
  it('lets people walk on ordinary streets and paths', () => {
    expect(walkWeight({ class: 'minor' })).toBe(1);
    expect(walkWeight({ class: 'path', subclass: 'footway' })).toBeLessThan(1);
  });

  it('keeps walkers off motorways, railways, expressways and building sites', () => {
    expect(walkWeight({ class: 'motorway' })).toBeNull();
    expect(walkWeight({ class: 'rail' })).toBeNull();
    expect(walkWeight({ class: 'primary', expressway: 1 })).toBeNull();
    expect(walkWeight({ class: 'minor_construction' })).toBeNull();
  });

  it('respects closed and private ways unless walking is allowed by name', () => {
    expect(walkWeight({ class: 'service', access: 'no' })).toBeNull();
    expect(walkWeight({ class: 'path', subclass: 'cycleway', foot: 'no' })).toBeNull();
    expect(walkWeight({ class: 'service', access: 'no', foot: 'yes' })).not.toBeNull();
  });

  it('skips station platforms and indoor corridors', () => {
    expect(walkWeight({ class: 'path', subclass: 'platform' })).toBeNull();
    expect(walkWeight({ class: 'path', subclass: 'footway', indoor: 1 })).toBeNull();
  });

  it('makes big roads cost more than quiet ones', () => {
    expect(walkWeight({ class: 'trunk' })!).toBeGreaterThan(walkWeight({ class: 'primary' })!);
    expect(walkWeight({ class: 'primary' })!).toBeGreaterThan(walkWeight({ class: 'minor' })!);
  });
});

describe('levelOf', () => {
  it('puts bridges above the ground and tunnels below it', () => {
    expect(levelOf({})).toBe(0);
    expect(levelOf({ brunnel: 'bridge' })).toBe(1);
    expect(levelOf({ brunnel: 'tunnel' })).toBe(-1);
    expect(levelOf({ brunnel: 'bridge', layer: 2 })).toBe(2);
  });
});

describe('clipToTile', () => {
  it('leaves a line inside the tile alone', () => {
    expect(clipToTile([[10, 10], [50, 60], [90, 10]], 100)).toEqual([[[10, 10], [50, 60], [90, 10]]]);
  });

  it('cuts a line where it leaves the tile', () => {
    expect(clipToTile([[50, 50], [150, 50]], 100)).toEqual([[[50, 50], [100, 50]]]);
  });

  it('cuts at the same place from both sides of an edge', () => {
    const left = clipToTile([[40, 10], [120, 50]], 100)[0];
    // The neighbour sees the same street shifted one tile to the left.
    const right = clipToTile([[-60, 10], [20, 50]], 100)[0];
    expect(left[left.length - 1]).toEqual([100, 40]);
    expect(right[0]).toEqual([0, 40]);
  });

  it('splits a line that leaves and comes back', () => {
    const pieces = clipToTile([[50, 50], [150, 50], [150, 80], [50, 80]], 100);
    expect(pieces).toEqual([[[50, 50], [100, 50]], [[100, 80], [50, 80]]]);
  });

  it('drops a line that is wholly outside', () => {
    expect(clipToTile([[-30, 10], [-10, 90]], 100)).toEqual([]);
  });
});

describe('tilesCovering', () => {
  it('finds the one tile around a point', () => {
    expect(tilesCovering(77.5946, 12.9716, 77.5946, 12.9716)).toEqual([{ x: 11723, y: 7596 }]);
  });

  it('covers a box that spans several tiles', () => {
    const tiles = tilesCovering(77.58, 12.96, 77.62, 12.99);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    expect(new Set(tiles.map((t) => `${t.x}/${t.y}`)).size).toBe(tiles.length);
  });
});
