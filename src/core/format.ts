// Numbers as people read them.

export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/** Minutes to walk a distance at an easy 5 km/h. */
export function walkingMinutes(metres: number): number {
  return (metres / 1000 / 5) * 60;
}

export function formatDuration(minutes: number): string {
  const rounded = minutes < 60 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** How much longer the route is than the line, in words. Empty when there is nothing worth saying. */
export function extraDistance(drawnMetres: number, routeMetres: number): string {
  const extra = routeMetres - drawnMetres;
  if (drawnMetres <= 0 || extra < 100 || extra / drawnMetres < 0.05) return '';
  return `${formatDistance(extra)} more than your line`;
}
