// Makes a picture of the route to post: the map with the route on it, and the numbers underneath.
import type { LonLat } from '../core/geo.ts';
import type { MapView } from './mapView.ts';

const SIZE = 1080;
const FOOTER = 220;

export async function routePicture(view: MapView, route: readonly LonLat[], headline: string, detail: string): Promise<Blob> {
  const map = view.map;
  const before = { center: map.getCenter(), zoom: map.getZoom() };
  view.showDrawing(false);
  try {
    // Frame the route in the largest square the map can show, with a margin, and wait for the
    // map to finish drawing it.
    const canvas = map.getCanvas();
    const side = Math.min(canvas.clientWidth, canvas.clientHeight);
    const left = (canvas.clientWidth - side) / 2;
    const top = (canvas.clientHeight - side) / 2;
    const margin = side * 0.09;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    for (const [lon, lat] of route) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    map.fitBounds([west, south, east, north], {
      padding: { left: left + margin, right: left + margin, top: top + margin, bottom: top + margin },
      animate: false,
    });
    await settled(view);
    const ratio = canvas.width / canvas.clientWidth;

    const out = document.createElement('canvas');
    out.width = SIZE;
    out.height = SIZE + FOOTER;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    // The map's pixels only exist right after it paints, so copy them in that moment.
    await new Promise<void>((resolve) => {
      map.once('render', () => {
        ctx.drawImage(canvas, left * ratio, top * ratio, side * ratio, side * ratio, 0, 0, SIZE, SIZE);
        resolve();
      });
      map.triggerRepaint();
    });

    ctx.fillStyle = '#17202e';
    ctx.font = '700 64px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(headline, 56, SIZE + 96, SIZE - 112);
    ctx.fillStyle = '#5b6676';
    ctx.font = '500 34px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(detail, 56, SIZE + 150, SIZE - 112);
    ctx.font = '400 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('Map data © OpenStreetMap contributors · OpenFreeMap', 56, SIZE + 196, SIZE - 112);

    return await new Promise<Blob>((resolve, reject) =>
      out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture.'))), 'image/png'),
    );
  } finally {
    view.showDrawing(true);
    map.jumpTo(before);
  }
}

/** Waits until the map has finished loading and painting what is in view (or four seconds). */
function settled(view: MapView): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 4000);
    view.map.once('idle', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}
