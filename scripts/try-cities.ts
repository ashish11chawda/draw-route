// Live check: plans a 2.6 km heart in Bengaluru and Pune from real map tiles, prints the numbers
// and writes a picture of each to out/. Run with `npm run try:cities`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Frame, type LonLat } from '../src/core/geo.ts';
import { Planner, openFreeMapSource, type Plan } from '../src/core/planner.ts';
import { heart, star, word, type UnitPoint } from '../src/core/shapes.ts';

const PLACES: { name: string; centre: LonLat }[] = [
  { name: 'bengaluru', centre: [77.5946, 12.9716] },
  { name: 'pune', centre: [73.8567, 18.5204] },
];
const SHAPES: Record<string, UnitPoint[]> = { heart: heart(), star: star(), hi: word('HI') };
const WIDTH_M = Number(process.env.WIDTH_M ?? 2600);
const only = process.argv[2];

function place(shape: UnitPoint[], centre: LonLat, width: number): LonLat[] {
  const frame = Frame.around(centre[0], centre[1]);
  return shape.map(([x, y]) => frame.toLonLat({ x: (x - 0.5) * width, y: (y - 0.5) * width }));
}

function picture(plans: Plan[], labels: string[]): string {
  const frame = Frame.around(plans[0].drawing[0][0], plans[0].drawing[0][1]);
  const all = plans.flatMap((p) => [...p.drawing, ...p.route]).map((p) => frame.toMetres(p));
  const minX = Math.min(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const w = Math.max(...all.map((p) => p.x)) - minX;
  const h = Math.max(...all.map((p) => p.y)) - minY;
  const panel = 600;
  const scale = (panel - 40) / Math.max(w, h);
  const path = (pts: LonLat[], dx: number) =>
    pts.map((p, i) => { const m = frame.toMetres(p); return `${i ? 'L' : 'M'}${(dx + 20 + (m.x - minX) * scale).toFixed(1)} ${(20 + (m.y - minY) * scale).toFixed(1)}`; }).join('');
  const panels = plans.map((p, i) => `
    <path d="${path(p.drawing, i * panel)}" fill="none" stroke="#3b82f6" stroke-width="2" stroke-dasharray="6 5"/>
    <path d="${path(p.route, i * panel)}" fill="none" stroke="#e11d48" stroke-width="3" stroke-linejoin="round"/>
    <text x="${i * panel + 20}" y="${panel + 18}" font-family="sans-serif" font-size="15">${labels[i]}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${panel * plans.length}" height="${panel + 30}" style="background:#fff">${panels.join('')}</svg>`;
}

const km = (m: number) => (m / 1000).toFixed(1) + ' km';
mkdirSync('out', { recursive: true });
for (const { name, centre } of PLACES) {
  for (const [shapeName, shape] of Object.entries(SHAPES)) {
    if (only && only !== shapeName) continue;
    const planner = new Planner(openFreeMapSource());
    const drawing = place(shape, centre, WIDTH_M);
    let t = performance.now();
    const first = await planner.plan(drawing);
    const firstMs = performance.now() - t;
    t = performance.now();
    const again = await planner.plan(drawing);
    const routeMs = performance.now() - t;
    t = performance.now();
    const fits = await planner.betterFits(drawing);
    const fitMs = performance.now() - t;
    console.log(
      `${name} ${shapeName}: drawn ${km(first.drawingMetres)}, route ${km(first.routeMetres)} (x${(first.routeMetres / first.drawingMetres).toFixed(2)}), ` +
        `score ${first.score} (missed ${first.missedMetres.toFixed(0)} m, strayed ${first.strayedMetres.toFixed(0)} m) | ` +
        `tiles+network+route ${firstMs.toFixed(0)} ms, route alone ${routeMs.toFixed(0)} ms, better fit ${fitMs.toFixed(0)} ms`,
    );
    if (again.routeMetres !== first.routeMetres) console.log('  !! the same drawing gave a different route the second time');
    fits.forEach((f, i) =>
      console.log(`  fit ${i + 1}: route ${km(f.routeMetres)}, score ${f.score}, move ${f.transform.dx.toFixed(0)},${f.transform.dy.toFixed(0)} m, turn ${f.transform.turn}, size x${f.transform.scale}`),
    );
    const shown = [first, ...fits];
    writeFileSync(`out/${name}-${shapeName}.svg`, picture(shown, ['as drawn: ' + first.score, ...fits.map((f, i) => `fit ${i + 1}: ${f.score}`)]));
  }
}
