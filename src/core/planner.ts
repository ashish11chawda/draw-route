// The whole job in one place: drawing in, route out. Runs in the browser's background worker and
// in the command-line check alike.
import { findBetterFits, fitReach, streetIndex, type Fit } from './fit.ts';
import { Frame, type LonLat, type Pt } from './geo.ts';
import { buildNetwork, type Network } from './network.ts';
import { NO_TRANSFORM, SegmentIndex, boxOf, lengthOf, sizeOf, type Transform } from './polyline.ts';
import { RouteFinder, type Route } from './route.ts';
import { closeness, type Closeness } from './score.ts';
import { decodeTile, tilesCovering, type RawLine, type TileId } from './tiles.ts';

export interface TileSource {
  /** The bytes of one zoom-14 tile. An empty array when the tile has nothing in it. */
  load(tile: TileId): Promise<Uint8Array>;
}

export interface Plan {
  /** The drawing this route was made for. Differs from what was drawn when a better fit moved it. */
  drawing: LonLat[];
  route: LonLat[];
  routeMetres: number;
  drawingMetres: number;
  closed: boolean;
  /** 0 to 100: how close the route is to the drawing. */
  score: number;
  missedMetres: number;
  strayedMetres: number;
  transform: Transform;
}

export type PlanProblem = 'too-big' | 'too-short' | 'no-streets' | 'no-map-data';

export class PlanError extends Error {
  readonly problem: PlanProblem;

  constructor(problem: PlanProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** Above this many tiles the street network gets too big to build on a phone. */
export const MAX_TILES = 30;
/** Drawings shorter than this many metres have too few streets to choose from. */
export const MIN_DRAWING_METRES = 150;

interface Area {
  key: string;
  frame: Frame;
  net: Network;
  finder: RouteFinder;
  streets?: SegmentIndex;
}

export class Planner {
  private readonly source: TileSource;
  private readonly tileLines = new Map<string, Promise<RawLine[]>>();
  private area: Area | null = null;

  constructor(source: TileSource) {
    this.source = source;
  }

  /** The route for a drawing, exactly where it was drawn. */
  async plan(drawing: readonly LonLat[]): Promise<Plan> {
    const area = await this.areaFor(drawing);
    const metres = drawing.map((p) => area.frame.toMetres(p));
    const route = area.finder.find(metres);
    if (!route) throw new PlanError('no-streets', 'No streets to walk on here.');
    return toPlan(area.frame, metres, route, closeness(metres, route.points), NO_TRANSFORM);
  }

  /** The best few placements near where it was drawn, best first. */
  async betterFits(drawing: readonly LonLat[], onProgress?: (done: number, total: number) => void): Promise<Plan[]> {
    const area = await this.areaFor(drawing);
    area.streets ??= streetIndex(area.net);
    const metres = drawing.map((p) => area.frame.toMetres(p));
    const fits: Fit[] = findBetterFits(area.finder, area.streets, metres, { onProgress });
    if (fits.length === 0) throw new PlanError('no-streets', 'No streets to walk on here.');
    return fits.map((fit) => toPlan(area.frame, fit.drawing, fit.route, fit.closeness, fit.transform));
  }

  /** Loads the tiles round the drawing and builds the street network, unless the last one still fits. */
  private async areaFor(drawing: readonly LonLat[]): Promise<Area> {
    if (drawing.length < 2) throw new PlanError('too-short', 'Draw a longer line.');
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of drawing) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
    const frame = Frame.around((minLon + maxLon) / 2, (minLat + maxLat) / 2);
    const metres: Pt[] = drawing.map((p) => frame.toMetres(p));
    if (lengthOf(metres) < MIN_DRAWING_METRES) throw new PlanError('too-short', 'Draw a longer line.');

    // Room round the drawing for the route to wander and for a better fit to move it.
    const margin = Math.max(350, fitReach(sizeOf(metres)) + 150);
    const box = boxOf(metres);
    const [west, north] = frame.toLonLat({ x: box.minX - margin, y: box.minY - margin });
    const [east, south] = frame.toLonLat({ x: box.maxX + margin, y: box.maxY + margin });
    const tiles = tilesCovering(west, south, east, north);
    if (tiles.length > MAX_TILES) throw new PlanError('too-big', 'This drawing covers too much ground.');

    const key = tiles.map((t) => `${t.x}/${t.y}`).join(' ');
    if (this.area?.key === key) return this.area;
    const lines = (await Promise.all(tiles.map((t) => this.linesOf(t)))).flat();
    if (lines.length === 0) throw new PlanError('no-streets', 'No streets to walk on here.');
    const net = buildNetwork(lines, frame);
    this.area = { key, frame, net, finder: new RouteFinder(net) };
    return this.area;
  }

  private linesOf(tile: TileId): Promise<RawLine[]> {
    const key = `${tile.x}/${tile.y}`;
    let lines = this.tileLines.get(key);
    if (!lines) {
      lines = this.source.load(tile).then(
        (bytes) => (bytes.length ? decodeTile(bytes, tile) : []),
        (cause) => {
          this.tileLines.delete(key);
          throw new PlanError('no-map-data', `Could not load the map data (${cause instanceof Error ? cause.message : cause}).`);
        },
      );
      this.tileLines.set(key, lines);
    }
    return lines;
  }
}

function toPlan(frame: Frame, drawing: readonly Pt[], route: Route, score: Closeness, transform: Transform): Plan {
  return {
    drawing: drawing.map((p) => frame.toLonLat(p)),
    route: route.points.map((p) => frame.toLonLat(p)),
    routeMetres: route.length,
    drawingMetres: lengthOf(drawing),
    closed: route.closed,
    score: score.score,
    missedMetres: score.missed,
    strayedMetres: score.strayed,
    transform,
  };
}

/** Street data from OpenFreeMap: the same tiles the map on screen is drawn from. */
export function openFreeMapSource(fetcher: typeof fetch = fetch): TileSource {
  let template: Promise<string> | null = null;
  const tileUrl = (): Promise<string> => {
    template ??= fetcher('https://tiles.openfreemap.org/planet')
      .then((res) => {
        if (!res.ok) throw new Error(`map index answered ${res.status}`);
        return res.json() as Promise<{ tiles: string[] }>;
      })
      .then((info) => info.tiles[0])
      .catch((error) => {
        template = null;
        throw error;
      });
    return template;
  };
  return {
    async load(tile) {
      const url = (await tileUrl()).replace('{z}', '14').replace('{x}', String(tile.x)).replace('{y}', String(tile.y));
      const res = await fetcher(url);
      // The server answers "no content" or "not found" for open sea and other empty tiles.
      if (res.status === 204 || res.status === 404) return new Uint8Array();
      if (!res.ok) throw new Error(`map tile answered ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}
