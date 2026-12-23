import { describe, expect, it } from 'vitest';
import { toGpx } from './gpx.ts';

describe('toGpx', () => {
  const gpx = toGpx([[77.5946, 12.9716], [77.6, 12.98]], 'Heart <3 & co');

  it('writes one track point per route point, latitude and longitude the right way round', () => {
    expect(gpx.match(/<trkpt /g)).toHaveLength(2);
    expect(gpx).toContain('<trkpt lat="12.971600" lon="77.594600"/>');
  });

  it('is a GPX 1.1 track', () => {
    expect(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('<trkseg>');
  });

  it('keeps awkward characters in the name from breaking the file', () => {
    expect(gpx).toContain('<name>Heart &lt;3 &amp; co</name>');
    expect(gpx).not.toContain('<3');
  });

  it('credits the map data', () => {
    expect(gpx).toContain('OpenStreetMap');
  });
});
