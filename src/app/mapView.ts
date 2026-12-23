// The map: shows the drawing and the route, and turns finger or mouse strokes into lines.
import { AttributionControl, GeolocateControl, Map as MapLibre, NavigationControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LonLat } from '../core/geo.ts';
import type { UnitPoint } from '../core/shapes.ts';

setWorkerUrl(workerUrl);

const STYLE = 'https://tiles.openfreemap.org/styles/positron';
const VIEW_KEY = 'draw-route:view';
/** Bengaluru, until the map has been moved somewhere else. */
const FIRST_VIEW = { center: [77.5946, 12.9716] as LonLat, zoom: 13.6 };
export const ROUTE_COLOUR = '#e11d48';
export const DRAWING_COLOUR = '#2563eb';

const lineFeature = (points: readonly LonLat[]): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: points as LonLat[] },
});
const collection = (lines: readonly (readonly LonLat[])[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: lines.filter((line) => line.length > 1).map(lineFeature),
});

export class MapView {
  readonly map: MapLibre;
  /** Resolves once the map can take lines. */
  readonly ready: Promise<void>;
  private readonly container: HTMLElement;
  private strokes: LonLat[][] = [];
  private live: LonLat[] | null = null;
  private drawing = false;
  private onChange: () => void = () => {};

  constructor(container: HTMLElement) {
    this.container = container;
    this.map = new MapLibre({
      container,
      style: STYLE,
      ...savedView(),
      minZoom: 3,
      maxPitch: 0,
      // North stays up: a heart tilted by accident is not a heart.
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
    });
    // On a phone the panel covers the bottom of the map, so the credits go to the top.
    const phone = window.matchMedia('(max-width: 640px)').matches;
    this.map.addControl(new AttributionControl({ compact: phone }), phone ? 'top-left' : 'bottom-right');
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new GeolocateControl({ fitBoundsOptions: { maxZoom: 13.5 } }), 'top-right');
    this.map.on('moveend', () => {
      const { lng, lat } = this.map.getCenter();
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({ center: [lng, lat], zoom: this.map.getZoom() }));
      } catch {
        // Private browsing: the view just won't be remembered.
      }
    });
    this.ready = new Promise((resolve) => this.map.once('load', () => resolve(this.addLayers())));
    this.listenForStrokes();
  }

  private addLayers(): void {
    const map = this.map;
    // Under the street names, so they stay readable.
    const below = map.getLayer('waterway_line_label') ? 'waterway_line_label' : undefined;
    map.addSource('route', { type: 'geojson', data: collection([]) });
    map.addSource('drawing', { type: 'geojson', data: collection([]) });
    const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
    map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#fff', 'line-width': 8, 'line-opacity': 0.9 } }, below);
    map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': ROUTE_COLOUR, 'line-width': 4.5 } }, below);
    map.addLayer({
      id: 'drawing',
      type: 'line',
      source: 'drawing',
      layout: round,
      paint: { 'line-color': DRAWING_COLOUR, 'line-width': 3, 'line-dasharray': [1.2, 1.8] },
    });
  }

  /** Called whenever a stroke is added or removed. */
  onDrawingChange(listener: () => void): void {
    this.onChange = listener;
  }

  /** The whole drawing as one line: the strokes in the order they were drawn. */
  get line(): LonLat[] {
    return this.strokes.flat();
  }

  get strokeCount(): number {
    return this.strokes.length;
  }

  /** Draw mode: a drag draws a line and no longer moves the map. */
  setDrawMode(on: boolean): void {
    this.drawing = on;
    this.container.classList.toggle('is-drawing', on);
    for (const handler of [this.map.dragPan, this.map.touchZoomRotate, this.map.doubleClickZoom, this.map.boxZoom]) {
      if (on) handler.disable();
      else handler.enable();
    }
    if (!on) this.map.touchZoomRotate.disableRotation();
  }

  undo(): void {
    this.strokes.pop();
    this.refresh();
    this.onChange();
  }

  clear(): void {
    this.strokes = [];
    this.showRoute([]);
    this.refresh();
    this.onChange();
  }

  /** Replaces the drawing with one line. Does not announce a change. */
  setLine(line: readonly LonLat[]): void {
    this.strokes = line.length > 1 ? [[...line]] : [];
    this.refresh();
  }

  /** Shows a line in place of the drawing without changing the drawing (a moved "better fit"). */
  previewLine(line: readonly LonLat[]): void {
    this.source('drawing')?.setData(collection([line]));
  }

  showRoute(route: readonly LonLat[]): void {
    this.source('route')?.setData(collection([route]));
  }

  /** Hides or shows the dashed drawing, e.g. for a picture of the route alone. */
  showDrawing(visible: boolean): void {
    this.map.setLayoutProperty('drawing', 'visibility', visible ? 'visible' : 'none');
  }

  /**
   * Puts a ready-made shape in the middle of the part of the map that is in view,
   * filling `fill` of its smaller side. Returns the width of the shape's box in metres.
   */
  placeShape(shape: readonly UnitPoint[], covered: DOMRect | null, fill = 0.72): number {
    const box = this.clearArea(covered);
    const side = Math.min(box.width, box.height) * fill;
    const left = box.x + (box.width - side) / 2;
    const top = box.y + (box.height - side) / 2;
    const toLonLat = (x: number, y: number): LonLat => {
      const p = this.map.unproject([left + x * side, top + y * side]);
      return [p.lng, p.lat];
    };
    this.strokes = [shape.map(([x, y]) => toLonLat(x, y))];
    this.showRoute([]);
    this.refresh();
    this.onChange();
    const a = this.map.unproject([left, top + side / 2]);
    const b = this.map.unproject([left + side, top + side / 2]);
    return a.distanceTo(b);
  }

  /** Moves the map so the points fill the part that is in view. */
  fit(points: readonly LonLat[], covered: DOMRect | null, animate = true): void {
    if (points.length === 0) return;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const [lon, lat] of points) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    const whole = this.container.getBoundingClientRect();
    const box = this.clearArea(covered);
    const padding = {
      left: box.x + 32,
      top: box.y + 32,
      right: whole.width - box.x - box.width + 32,
      bottom: whole.height - box.y - box.height + 32,
    };
    this.map.fitBounds([west, south, east, north], { padding, animate, maxZoom: 16 });
  }

  /** Slides the map, without zooming, so the points sit in the middle of the part that is in view. */
  centre(points: readonly LonLat[], covered: DOMRect | null): void {
    if (points.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      const { x, y } = this.map.project(p);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const box = this.clearArea(covered);
    const dx = (minX + maxX) / 2 - (box.x + box.width / 2);
    const dy = (minY + maxY) / 2 - (box.y + box.height / 2);
    if (Math.hypot(dx, dy) > 12) this.map.panBy([dx, dy], { duration: 250 });
  }

  /** The part of the map not hidden behind the panel, in the map's own pixels. */
  private clearArea(covered: DOMRect | null): { x: number; y: number; width: number; height: number } {
    const whole = this.container.getBoundingClientRect();
    const area = { x: 0, y: 0, width: whole.width, height: whole.height };
    if (!covered) return area;
    if (covered.width >= whole.width * 0.9) {
      // A sheet across the bottom of a phone.
      area.height = Math.max(120, covered.top - whole.top);
    } else if (covered.left - whole.left < whole.width / 2) {
      // A panel down the left of a wide screen.
      area.x = covered.right - whole.left;
      area.width = Math.max(120, whole.width - area.x);
    }
    return area;
  }

  private source(id: string): GeoJSONSource | undefined {
    return this.map.getSource(id) as GeoJSONSource | undefined;
  }

  private refresh(): void {
    this.source('drawing')?.setData(collection(this.live ? [...this.strokes, this.live] : this.strokes));
  }

  private listenForStrokes(): void {
    const surface = this.map.getCanvasContainer();
    let pointer: number | null = null;
    let lastX = 0;
    let lastY = 0;
    const at = (event: PointerEvent): LonLat => {
      const rect = surface.getBoundingClientRect();
      const p = this.map.unproject([event.clientX - rect.left, event.clientY - rect.top]);
      return [p.lng, p.lat];
    };
    surface.addEventListener('pointerdown', (event) => {
      if (!this.drawing || pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
      pointer = event.pointerId;
      surface.setPointerCapture(pointer);
      this.live = [at(event)];
      lastX = event.clientX;
      lastY = event.clientY;
      event.preventDefault();
    });
    surface.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointer || !this.live) return;
      // A point every few pixels is plenty, and keeps a shaky finger from flooding the line.
      if (Math.hypot(event.clientX - lastX, event.clientY - lastY) < 4) return;
      lastX = event.clientX;
      lastY = event.clientY;
      this.live.push(at(event));
      this.refresh();
    });
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = null;
      const stroke = this.live;
      this.live = null;
      if (stroke && stroke.length > 1) {
        this.strokes.push(stroke);
        this.onChange();
      }
      this.refresh();
    };
    surface.addEventListener('pointerup', finish);
    surface.addEventListener('pointercancel', finish);
  }
}

function savedView(): { center: LonLat; zoom: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
    if (
      saved &&
      Array.isArray(saved.center) &&
      Number.isFinite(saved.center[0]) &&
      Number.isFinite(saved.center[1]) &&
      Math.abs(saved.center[1]) < 85 &&
      Number.isFinite(saved.zoom)
    ) {
      return { center: [saved.center[0], saved.center[1]], zoom: saved.zoom };
    }
  } catch {
    // Unreadable or unavailable: start from the first view.
  }
  return FIRST_VIEW;
}
