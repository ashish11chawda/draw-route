import { describe, expect, it } from 'vitest';
import { buildNetwork, type Network } from './network.ts';
import { METRES as frame, street as line } from './testing/city.ts';
import type { RawLine } from './tiles.ts';

/** Can you walk from the junction nearest `from` to the one nearest `to`? */
function canWalk(net: Network, from: [number, number], to: [number, number]): boolean {
  const start = net.nearest(from[0], from[1], 5);
  const goal = net.nearest(to[0], to[1], 5);
  if (start < 0 || goal < 0) return false;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const node = queue.pop()!;
    if (node === goal) return true;
    for (let i = net.adjStart[node]; i < net.adjStart[node + 1]; i++) {
      if (!seen.has(net.adjTo[i])) {
        seen.add(net.adjTo[i]);
        queue.push(net.adjTo[i]);
      }
    }
  }
  return false;
}

const build = (lines: RawLine[]) => buildNetwork(lines, frame, { keepIslands: true });

describe('buildNetwork: junctions', () => {
  it('joins two streets that share a point', () => {
    const net = build([line([[0, 0], [100, 0]]), line([[100, 0], [100, 100]])]);
    expect(canWalk(net, [0, 0], [100, 100])).toBe(true);
  });

  it('joins a side street to the middle of a street that has no point there', () => {
    // The tiles drop points on straight streets, so the main street knows nothing of the junction.
    const net = build([line([[0, 0], [200, 0]]), line([[100, 1], [100, 100]])]);
    expect(canWalk(net, [0, 0], [100, 100])).toBe(true);
    expect(canWalk(net, [200, 0], [100, 100])).toBe(true);
  });

  it('joins two streets that cross where neither has a point', () => {
    const net = build([line([[0, 50], [100, 50]]), line([[50, 0], [50, 100]])]);
    expect(canWalk(net, [0, 50], [50, 100])).toBe(true);
    expect(canWalk(net, [50, 0], [100, 50])).toBe(true);
  });

  it('joins a street that passes through another street\'s corner point', () => {
    const net = build([line([[0, 50], [100, 50]]), line([[50, 0], [50, 50], [60, 100]])]);
    expect(canWalk(net, [0, 50], [60, 100])).toBe(true);
  });

  it('does not join streets that merely come close', () => {
    const net = build([line([[0, 0], [100, 0]]), line([[0, 10], [100, 10]])]);
    expect(canWalk(net, [0, 0], [0, 10])).toBe(false);
  });

  it('measures a split street correctly', () => {
    const net = build([line([[0, 0], [200, 0]]), line([[100, 0], [100, 100]])]);
    let total = 0;
    for (let i = 0; i < net.adjLen.length; i++) total += net.adjLen[i];
    // Every street is stored once in each direction.
    expect(total / 2).toBeCloseTo(300, 5);
  });
});

describe('buildNetwork: bridges and tunnels', () => {
  it('does not join a bridge to the road it crosses', () => {
    const net = build([line([[0, 50], [100, 50]]), line([[50, 0], [50, 100]], 1)]);
    expect(canWalk(net, [0, 50], [50, 100])).toBe(false);
  });

  it('does not join a bridge to the road below even when both have a point at the crossing', () => {
    const net = build([line([[0, 50], [50, 50], [100, 50]]), line([[50, 0], [50, 50], [50, 100]], 1)]);
    expect(canWalk(net, [0, 50], [50, 100])).toBe(false);
  });

  it('does not join a tunnel to the street above it', () => {
    const net = build([line([[0, 50], [100, 50]]), line([[50, 0], [50, 100]], -1)]);
    expect(canWalk(net, [0, 50], [50, 100])).toBe(false);
  });

  it('joins a bridge to the road it continues into at each end', () => {
    const net = build([
      line([[0, 0], [100, 0]]),
      line([[100, 0], [200, 0]], 1),
      line([[200, 0], [300, 0]]),
      line([[150, -50], [150, 50]]),
    ]);
    expect(canWalk(net, [0, 0], [300, 0])).toBe(true);
    expect(canWalk(net, [0, 0], [150, 50])).toBe(false);
  });

  it('joins two bridges on the same level that cross', () => {
    const net = build([line([[0, 50], [100, 50]], 1), line([[50, 0], [50, 100]], 1)]);
    expect(canWalk(net, [0, 50], [50, 100])).toBe(true);
  });
});

describe('buildNetwork: tile edges', () => {
  it('joins a street cut at a tile edge when the two cut ends are a hair apart', () => {
    const net = build([line([[0, 0], [100, 40]]), line([[100, 41], [200, 80]])]);
    expect(canWalk(net, [0, 0], [200, 80])).toBe(true);
  });
});

describe('buildNetwork: islands', () => {
  it('keeps only the largest connected part, so a route can never get stuck on an island', () => {
    const net = buildNetwork(
      [line([[0, 0], [100, 0], [100, 100]]), line([[100, 0], [200, 0]]), line([[500, 500], [520, 500]])],
      frame,
    );
    expect(net.nearest(510, 500, 30)).toBe(-1);
    expect(net.nearest(200, 0, 5)).toBeGreaterThanOrEqual(0);
  });
});

describe('Network.nearest', () => {
  it('finds the closest junction and gives up beyond the limit', () => {
    const net = build([line([[0, 0], [100, 0]])]);
    const node = net.nearest(90, 8, 50);
    expect([net.x[node], net.y[node]]).toEqual([100, 0]);
    expect(net.nearest(90, 300, 50)).toBe(-1);
  });
});
