// Ready-made shapes, each a single line inside a box from (0, 0) to (1, 1), y growing downwards.

export type UnitPoint = [number, number];

export function heart(): UnitPoint[] {
  const pts: UnitPoint[] = [];
  const steps = 120;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  // Starts and ends at the dip between the two lobes.
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push([x, y]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const scale = Math.max(maxX - minX, maxY - minY);
  const padX = (1 - (maxX - minX) / scale) / 2;
  const padY = (1 - (maxY - minY) / scale) / 2;
  return pts.map(([x, y]) => [(x - minX) / scale + padX, (y - minY) / scale + padY]);
}

export function star(): UnitPoint[] {
  const pts: UnitPoint[] = [];
  for (let i = 0; i <= 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 0.5 : 0.2;
    pts.push([0.5 + radius * Math.cos(angle), 0.525 + radius * Math.sin(angle)]);
  }
  return pts;
}

// Letters as one stroke each, on a grid 4 wide and 6 tall with the baseline at y = 6.
// A walk can't lift its feet, so every letter starts and ends on the baseline: where a letter
// needs the pen to go back (the bar of an A, the whole of an S), the stroke walks back along
// itself. Letters in a word are then joined by a short walk along the baseline.
const LETTERS: Record<string, number[][]> = {
  A: [[0, 6], [2, 0], [3, 3], [1, 3], [3, 3], [4, 6]],
  B: [[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3], [3, 3], [4, 4], [4, 5], [3, 6], [0, 6]],
  C: [[1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5]],
  D: [[0, 6], [0, 0], [2.5, 0], [4, 1.5], [4, 4.5], [2.5, 6], [0, 6]],
  E: [[0, 6], [0, 3], [3, 3], [0, 3], [0, 0], [4, 0], [0, 0], [0, 6], [4, 6]],
  F: [[0, 6], [0, 3], [3, 3], [0, 3], [0, 0], [4, 0], [0, 0], [0, 6]],
  G: [[1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [3, 0], [1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 3], [2, 3], [4, 3], [4, 6]],
  H: [[0, 6], [0, 0], [0, 3], [4, 3], [4, 0], [4, 6]],
  I: [[1, 6], [2, 6], [2, 0], [1, 0], [3, 0], [2, 0], [2, 6], [3, 6]],
  J: [[0, 5], [1, 6], [3, 6], [4, 5], [4, 0], [4, 6]],
  K: [[0, 6], [0, 0], [0, 3], [4, 0], [0, 3], [4, 6]],
  L: [[0, 6], [0, 0], [0, 6], [4, 6]],
  M: [[0, 6], [0, 0], [2, 3], [4, 0], [4, 6]],
  N: [[0, 6], [0, 0], [4, 6], [4, 0], [4, 6]],
  O: [[1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6]],
  P: [[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3], [0, 6]],
  Q: [[1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [3, 6], [3.5, 5.5], [2.5, 4.5], [4, 6]],
  R: [[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3], [1.5, 3], [4, 6]],
  S: [[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [3, 0], [1, 0], [0, 1], [0, 2], [1, 3], [3, 3], [4, 4], [4, 5], [3, 6]],
  T: [[2, 6], [2, 0], [0, 0], [4, 0], [2, 0], [2, 6]],
  U: [[1, 6], [0, 5], [0, 0], [0, 5], [1, 6], [3, 6], [4, 5], [4, 0], [4, 6]],
  V: [[2, 6], [0, 0], [2, 6], [4, 0], [2, 6]],
  W: [[1, 6], [0, 0], [1, 6], [2, 2.5], [3, 6], [4, 0], [3, 6]],
  X: [[0, 6], [4, 0], [2, 3], [0, 0], [2, 3], [4, 6]],
  Y: [[2, 6], [2, 3], [0, 0], [2, 3], [4, 0], [2, 3], [2, 6]],
  Z: [[0, 6], [4, 0], [0, 0], [4, 0], [0, 6], [4, 6]],
};

export function hasLetter(char: string): boolean {
  return char.toUpperCase() in LETTERS;
}

/** How many letters of the text can be drawn. */
export function letterCount(text: string): number {
  return [...text].filter(hasLetter).length;
}

/**
 * A word as one line: each letter is drawn in turn and joined to the next along the baseline,
 * the way you would walk it. Characters without a shape are skipped.
 */
export function word(text: string): UnitPoint[] {
  const letters = [...text.toUpperCase()].filter(hasLetter);
  if (letters.length === 0) return [];
  const gap = 1.6;
  const width = letters.length * 4 + (letters.length - 1) * gap;
  const scale = Math.max(width, 6);
  const padX = (1 - width / scale) / 2;
  const padY = (1 - 6 / scale) / 2;
  const pts: UnitPoint[] = [];
  letters.forEach((letter, i) => {
    const left = i * (4 + gap);
    for (const [x, y] of LETTERS[letter]) pts.push([(left + x) / scale + padX, y / scale + padY]);
  });
  return pts;
}
