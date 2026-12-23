import { describe, expect, it } from 'vitest';
import { extraDistance, formatDistance, formatDuration, walkingMinutes } from './format.ts';

describe('formatDistance', () => {
  it('uses metres under a kilometre and kilometres above', () => {
    expect(formatDistance(847)).toBe('850 m');
    expect(formatDistance(1000)).toBe('1.0 km');
    expect(formatDistance(12_540)).toBe('12.5 km');
  });
});

describe('walking time', () => {
  it('assumes an easy 5 km/h', () => {
    expect(walkingMinutes(5000)).toBe(60);
  });

  it('reads as minutes, then hours and minutes to the nearest five', () => {
    expect(formatDuration(0.2)).toBe('1 min');
    expect(formatDuration(42.4)).toBe('42 min');
    expect(formatDuration(60)).toBe('1 h');
    expect(formatDuration(152)).toBe('2 h 30 min');
    expect(formatDuration(58)).toBe('58 min');
    expect(formatDuration(59.6)).toBe('1 h');
  });
});

describe('extraDistance', () => {
  it('says how much longer the real route is', () => {
    expect(extraDistance(8300, 13_200)).toBe('4.9 km more than your line');
  });

  it('says nothing when the difference is small', () => {
    expect(extraDistance(8000, 8050)).toBe('');
    expect(extraDistance(8000, 8300)).toBe('');
    expect(extraDistance(8000, 7000)).toBe('');
    expect(extraDistance(0, 500)).toBe('');
  });
});
