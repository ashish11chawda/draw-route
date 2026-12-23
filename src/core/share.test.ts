import { describe, expect, it } from 'vitest';
import type { LonLat } from './geo.ts';
import { decodeLine, encodeLine, fromHash, toHash } from './share.ts';

const heartish: LonLat[] = [
  [77.5946, 12.9716],
  [77.60012, 12.98001],
  [77.58, 12.96],
  [-0.12345, -51.5],
  [77.5946, 12.9716],
];

describe('share links', () => {
  it('gets the same drawing back, to the metre', () => {
    const back = decodeLine(encodeLine(heartish))!;
    expect(back).toHaveLength(heartish.length);
    back.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(heartish[i][0], 5);
      expect(p[1]).toBeCloseTo(heartish[i][1], 5);
    });
  });

  it('uses only characters that are safe in a link', () => {
    expect(encodeLine(heartish)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('keeps a long drawing short', () => {
    const line: LonLat[] = [];
    for (let i = 0; i < 100; i++) line.push([77.59 + i * 0.0003, 12.97 + Math.sin(i / 8) * 0.002]);
    expect(encodeLine(line).length).toBeLessThan(100 * 6);
    expect(decodeLine(encodeLine(line))).toHaveLength(100);
  });

  it('copes with every length of text', () => {
    for (let n = 2; n < 9; n++) {
      const line = heartish.slice(0, 2).concat(Array.from({ length: n }, (_, i): LonLat => [77.59 + i * 0.001, 12.97]));
      expect(decodeLine(encodeLine(line))).toHaveLength(line.length);
    }
  });

  it('reads a drawing out of a link and ignores the rest', () => {
    const hash = `#${toHash(heartish)}`;
    expect(fromHash(hash)).toHaveLength(heartish.length);
    expect(fromHash(`#x=1&${toHash(heartish)}`)).toHaveLength(heartish.length);
    expect(fromHash('')).toBeNull();
    expect(fromHash('#about')).toBeNull();
  });

  it('refuses text that is not a drawing', () => {
    expect(decodeLine('not a drawing!')).toBeNull();
    expect(decodeLine('A')).toBeNull();
    expect(decodeLine('____________')).toBeNull();
    // One point is not a line.
    expect(decodeLine(encodeLine([[77.5, 12.9]]))).toBeNull();
  });
});
