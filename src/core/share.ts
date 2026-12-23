// Packs a drawing into a short piece of text for a link, and back.
//
// Points are rounded to 5 decimal places (about a metre), stored as the step from the point
// before, and written in the web-safe base64 alphabet, so the text needs no escaping in a link.
import type { LonLat } from './geo.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const PRECISION = 1e5;

export function encodeLine(points: readonly LonLat[]): string {
  const bytes: number[] = [];
  const put = (value: number) => {
    // Zigzag so small negative steps stay small, then 7 bits at a time.
    let v = value < 0 ? -2 * value - 1 : 2 * value;
    while (v >= 0x80) {
      bytes.push((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    bytes.push(v);
  };
  let lastLon = 0;
  let lastLat = 0;
  for (const [lon, lat] of points) {
    const qLon = Math.round(lon * PRECISION);
    const qLat = Math.round(lat * PRECISION);
    put(qLon - lastLon);
    put(qLat - lastLat);
    lastLon = qLon;
    lastLat = qLat;
  }
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    text += ALPHABET[a >> 2] + ALPHABET[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) text += ALPHABET[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < bytes.length) text += ALPHABET[c & 63];
  }
  return text;
}

/** The points in the text, or null when the text is not a drawing. */
export function decodeLine(text: string): LonLat[] | null {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (i + k < text.length ? ALPHABET.indexOf(text[i + k]) : 0));
    if (n.includes(-1)) return null;
    bytes.push((n[0] << 2) | (n[1] >> 4));
    if (i + 2 < text.length) bytes.push(((n[1] & 15) << 4) | (n[2] >> 2));
    if (i + 3 < text.length) bytes.push(((n[2] & 3) << 6) | n[3]);
  }
  const values: number[] = [];
  let value = 0;
  let scale = 1;
  for (const byte of bytes) {
    value += (byte & 0x7f) * scale;
    if (byte & 0x80) {
      scale *= 0x80;
      if (scale > 2 ** 35) return null;
    } else {
      values.push(value % 2 ? -(value + 1) / 2 : value / 2);
      value = 0;
      scale = 1;
    }
  }
  if (scale !== 1 || values.length < 4 || values.length % 2) return null;
  const points: LonLat[] = [];
  let lon = 0;
  let lat = 0;
  for (let i = 0; i < values.length; i += 2) {
    lon += values[i];
    lat += values[i + 1];
    if (Math.abs(lon) > 180 * PRECISION || Math.abs(lat) > 85 * PRECISION) return null;
    points.push([lon / PRECISION, lat / PRECISION]);
  }
  return points;
}

/** The part of a link after the #, for this drawing. */
export function toHash(points: readonly LonLat[]): string {
  return `d=${encodeLine(points)}`;
}

/** The drawing in a link's # part, or null when there is none. */
export function fromHash(hash: string): LonLat[] | null {
  const match = /(?:^|[#&])d=([A-Za-z0-9_-]+)/.exec(hash);
  return match ? decodeLine(match[1]) : null;
}
