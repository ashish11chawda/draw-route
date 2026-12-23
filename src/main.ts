import './style.css';
import { MapView } from './app/mapView.ts';
import { routePicture } from './app/picture.ts';
import { PlanClient, PlanFailure } from './app/planClient.ts';
import { extraDistance, formatDistance, formatDuration, walkingMinutes } from './core/format.ts';
import { Frame, type LonLat } from './core/geo.ts';
import { toGpx } from './core/gpx.ts';
import type { Plan } from './core/planner.ts';
import { lengthOf, simplify, sizeOf } from './core/polyline.ts';
import { scoreLabel } from './core/score.ts';
import { fromHash, toHash } from './core/share.ts';
import { heart, letterCount, star, word, type UnitPoint } from './core/shapes.ts';

type Stage = 'draw' | 'working' | 'result' | 'fitting';

interface Option {
  plan: Plan;
  label: string;
  detail: string;
}

const state = {
  stage: 'draw' as Stage,
  drawMode: false,
  lettersOpen: false,
  letters: '',
  /** Length and size (corner to corner) of the drawing, in metres. */
  lineMetres: 0,
  lineSize: 0,
  hint: '',
  error: '',
  /** The route for the drawing exactly as drawn. */
  asDrawn: null as Plan | null,
  /** The placements on offer once a better fit has been looked for. */
  options: [] as Option[],
  picked: 0,
  progress: null as { done: number; total: number } | null,
};

const panel = document.querySelector<HTMLElement>('#panel')!;
const viewEl = document.querySelector<HTMLElement>('#view')!;
const toastEl = document.querySelector<HTMLElement>('#toast')!;
const mapView = new MapView(document.querySelector<HTMLElement>('#map')!);
const client = new PlanClient();
/** Guards against an answer arriving after the drawing it was for has changed. */
let job = 0;

const shown = (): Plan | null => (state.options.length ? state.options[state.picked].plan : state.asDrawn);
const panelBox = () => panel.getBoundingClientRect();
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const ICONS = {
  draw: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/><path d="M14 7l3 3"/></svg>',
  move: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>',
  heart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/></svg>',
  star: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z"/></svg>',
};

function measure(line: readonly LonLat[]): void {
  if (line.length < 2) {
    state.lineMetres = 0;
    state.lineSize = 0;
    return;
  }
  const frame = Frame.around(line[0][0], line[0][1]);
  const metres = line.map((p) => frame.toMetres(p));
  state.lineMetres = lengthOf(metres);
  state.lineSize = sizeOf(metres);
}

function render(): void {
  const parts: string[] = [];
  if (state.stage === 'draw') parts.push(...drawParts());
  else if (state.stage === 'working') parts.push('<div class="working"><span class="spinner"></span><span>Finding streets that fit your line…</span></div>');
  else if (state.stage === 'fitting') parts.push(...fittingParts());
  else parts.push(...resultParts());
  if (state.error) parts.push(`<p class="note warn" role="alert">${escapeHtml(state.error)}</p>`);
  viewEl.innerHTML = parts.join('');
}

function drawParts(): string[] {
  const parts: string[] = [];
  const hasLine = state.lineMetres > 0;
  if (!hasLine) {
    parts.push('<p class="lede">Move the map to where you want to walk. Then draw a shape, or pick one, and get a real route on streets in that shape.</p>');
  }
  parts.push(`<div class="switch" role="group" aria-label="What a drag on the map does">
    <button data-do="draw-mode" aria-pressed="${state.drawMode}">${ICONS.draw}Draw</button>
    <button data-do="move-mode" aria-pressed="${!state.drawMode}">${ICONS.move}Move map</button>
  </div>`);
  parts.push(`<div><p class="label">Or place a shape</p><div class="row" style="margin-top:6px">
    <button data-do="heart">${ICONS.heart}Heart</button>
    <button data-do="star">${ICONS.star}Star</button>
    <button data-do="letters" aria-expanded="${state.lettersOpen}">Letters</button>
  </div></div>`);
  if (state.lettersOpen) {
    parts.push(`<form class="letters" data-form="letters">
      <input name="text" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="A to Z" aria-label="Letters to draw" value="${escapeHtml(state.letters)}" />
      <button type="submit">Place</button>
    </form>`);
  }
  if (state.hint) parts.push(`<p class="note">${escapeHtml(state.hint)}</p>`);
  if (hasLine) {
    parts.push(`<div class="measure"><span>Your line</span><strong>${formatDistance(state.lineMetres)}</strong></div>`);
    if (state.lineSize < 900) {
      parts.push('<p class="note warn">This is small. Streets are usually too far apart for shapes under about 1 km across: zoom out and draw it bigger.</p>');
    } else if (state.lineSize > 14_000) {
      parts.push('<p class="note warn">This is very big. Shapes over about 10 km across are too much to plan here: zoom in and draw it smaller.</p>');
    }
    parts.push(`<div class="row">
      <button data-do="undo" ${mapView.strokeCount ? '' : 'disabled'}>Undo</button>
      <button data-do="clear">Clear</button>
    </div>`);
    parts.push('<button class="primary" data-do="route">Make route</button>');
  } else if (state.drawMode) {
    parts.push('<p class="note">Drag on the map to draw. Lift and drag again to add to the line.</p>');
  }
  return parts;
}

function fittingParts(): string[] {
  const p = state.progress;
  return [
    `<div class="working"><span class="spinner"></span><span>Trying nearby spots, turns and sizes${p ? `: ${p.done} of ${p.total}` : '…'}</span></div>`,
    `<progress max="${p?.total ?? 1}" value="${p?.done ?? 0}" aria-label="Progress"></progress>`,
  ];
}

function resultParts(): string[] {
  const plan = shown();
  if (!plan) return [];
  const parts: string[] = [];
  parts.push(`<dl class="stats">
    <div><dt>Distance</dt><dd>${formatDistance(plan.routeMetres)}</dd></div>
    <div><dt>Walking</dt><dd>${formatDuration(walkingMinutes(plan.routeMetres))}</dd></div>
    <div><dt>How close</dt><dd>${plan.score}%<small>${scoreLabel(plan.score)}</small></dd></div>
  </dl>`);
  const extra = extraDistance(plan.drawingMetres, plan.routeMetres);
  if (extra) parts.push(`<p class="note">${extra}. Real streets rarely run straight along it.</p>`);
  if (plan.score < 50) {
    parts.push('<p class="note warn">The streets here don\'t suit this shape at this size. Try a better fit, or draw it bigger.</p>');
  }
  if (state.options.length) {
    parts.push(`<div><p class="label">Pick a fit</p><div class="options" style="margin-top:6px">${state.options
      .map(
        (option, i) => `<button data-do="pick" data-index="${i}" aria-pressed="${i === state.picked}">
          <span><b>${escapeHtml(option.label)}</b><br />${escapeHtml(option.detail)}</span>
          <b>${option.plan.score}%</b>
        </button>`,
      )
      .join('')}</div></div>`);
  } else {
    parts.push('<button data-do="fit">Find a better fit</button>');
  }
  parts.push(`<div class="row">
    <button class="primary" data-do="gpx">Get GPX for running apps</button>
  </div>
  <div class="row">
    <button data-do="share">Share link</button>
    <button data-do="picture">Save picture</button>
  </div>
  <button class="quiet" data-do="change">Change the drawing</button>`);
  parts.push('<p class="note warn">Check the route before you set off. The map can\'t see gates, private lanes or unsafe roads.</p>');
  return parts;
}

let toastTimer = 0;
function toast(message: string): void {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.hidden = true), 4200);
}

const PROBLEMS: Record<string, string> = {
  'too-big': 'That covers too much ground to plan here. Zoom in and draw it smaller: up to about 10 km across works.',
  'too-short': 'That line is too short. Draw a longer one.',
  'no-streets': 'There are no streets to walk on here. Try somewhere else.',
  'no-map-data': "Couldn't load the map data. Check your connection and try again.",
  unknown: 'Something went wrong while finding the route. Try again.',
};
const explain = (error: unknown) => PROBLEMS[error instanceof PlanFailure ? error.problem : 'unknown'];

function setStage(stage: Stage): void {
  state.stage = stage;
  if (stage !== 'draw') mapView.setDrawMode(false);
  else mapView.setDrawMode(state.drawMode);
}

function setDrawMode(on: boolean): void {
  state.drawMode = on;
  mapView.setDrawMode(on);
  render();
}

/** Back to a blank route, keeping whatever is drawn. */
function forgetRoute(): void {
  job++;
  state.asDrawn = null;
  state.options = [];
  state.picked = 0;
  state.progress = null;
  mapView.showRoute([]);
  history.replaceState(null, '', location.pathname + location.search);
}

function place(shape: UnitPoint[], fill: number, letters = 0): void {
  if (shape.length < 2) {
    toast('Type some letters from A to Z first.');
    return;
  }
  forgetRoute();
  state.error = '';
  setStage('draw');
  const width = mapView.placeShape(shape, panelBox(), fill);
  state.hint =
    letters && width / letters < 800
      ? 'For letters you can read, zoom out until each letter is about 1 km wide, then place it again.'
      : 'Zoom or move the map and place it again to change its size or spot.';
  render();
  // The panel has just grown: keep the shape clear of it.
  mapView.centre(mapView.line, panelBox());
}

async function makeRoute(): Promise<void> {
  const line = mapView.line;
  if (line.length < 2) return;
  const mine = ++job;
  state.error = '';
  state.hint = '';
  setStage('working');
  render();
  try {
    const plan = await client.plan(line);
    if (mine !== job) return;
    state.asDrawn = plan;
    state.options = [];
    setStage('result');
    // Draw the panel first: the map is then fitted to the space the panel leaves.
    render();
    show(plan, true);
  } catch (error) {
    if (mine !== job) return;
    state.error = explain(error);
    setStage('draw');
    render();
  }
}

async function findBetterFit(): Promise<void> {
  const asDrawn = state.asDrawn;
  if (!asDrawn) return;
  const mine = ++job;
  state.error = '';
  state.progress = null;
  setStage('fitting');
  render();
  try {
    const fits = await client.betterFits(asDrawn.drawing, (done, total) => {
      if (mine !== job) return;
      state.progress = { done, total };
      render();
    });
    if (mine !== job) return;
    const moved = (plan: Plan) => plan.transform.dx !== 0 || plan.transform.dy !== 0 || plan.transform.turn !== 0 || plan.transform.scale !== 1;
    const better = fits.filter((plan) => moved(plan) && plan.score > asDrawn.score);
    state.options = [
      ...better.map((plan, i) => ({ plan, label: `Fit ${i + 1}`, detail: `${formatDistance(plan.routeMetres)} · ${describeMove(plan)}` })),
      { plan: asDrawn, label: 'As you drew it', detail: formatDistance(asDrawn.routeMetres) },
    ];
    state.picked = 0;
    if (better.length === 0) toast('Where you drew it is already the best spot nearby.');
    state.progress = null;
    setStage('result');
    render();
    show(state.options[0].plan, true);
  } catch (error) {
    if (mine !== job) return;
    state.error = explain(error);
    state.progress = null;
    setStage('result');
    render();
  }
}

/** What a better fit did to the drawing, in a few words. */
function describeMove(plan: Plan): string {
  const { dx, dy, turn, scale } = plan.transform;
  const words: string[] = [];
  const shift = Math.hypot(dx, dy);
  if (shift >= 1) words.push(`moved ${formatDistance(shift)}`);
  if (turn !== 0) words.push(`turned ${Math.abs(turn)}°`);
  if (scale !== 1) words.push(`${Math.round(Math.abs(scale - 1) * 100)}% ${scale > 1 ? 'bigger' : 'smaller'}`);
  return words.join(', ');
}

function show(plan: Plan, refit: boolean): void {
  mapView.previewLine(plan.drawing);
  mapView.showRoute(plan.route);
  if (refit) mapView.fit([...plan.route, ...plan.drawing], panelBox());
  history.replaceState(null, '', `#${toHash(tidy(plan.drawing))}`);
}

/** The drawing with needless points dropped, so links stay short. */
function tidy(line: readonly LonLat[]): LonLat[] {
  const frame = Frame.around(line[0][0], line[0][1]);
  return simplify(line.map((p) => frame.toMetres(p)), 3).map((p) => frame.toLonLat(p));
}

function routeName(plan: Plan): string {
  return `Drawn route, ${formatDistance(plan.routeMetres)}`;
}

function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Hands a file to the phone's share sheet when it can take it; otherwise saves it. Returns true if shared. */
async function shareFile(file: File, title: string): Promise<boolean> {
  if (!navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file], title });
  } catch (error) {
    // Closing the share sheet is not a failure; anything else falls back to saving.
    if (!(error instanceof DOMException && error.name === 'AbortError')) return false;
  }
  return true;
}

async function sendGpx(): Promise<void> {
  const plan = shown();
  if (!plan) return;
  const file = new File([toGpx(plan.route, routeName(plan))], 'draw-route.gpx', { type: 'application/gpx+xml' });
  if (await shareFile(file, routeName(plan))) return;
  download(file, file.name);
  toast('Saved draw-route.gpx. Open or import it in your running app to follow the route.');
}

async function shareLink(): Promise<void> {
  const plan = shown();
  if (!plan) return;
  const url = `${location.origin}${location.pathname}#${toHash(tidy(plan.drawing))}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Draw a route', text: `A ${formatDistance(plan.routeMetres)} walk in this shape`, url });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied. Anyone who opens it gets this route.');
  } catch {
    toast('The link is in the address bar: copy it from there.');
  }
}

async function savePicture(): Promise<void> {
  const plan = shown();
  if (!plan) return;
  try {
    const blob = await routePicture(
      mapView,
      plan.route,
      `${formatDistance(plan.routeMetres)} on foot`,
      `About ${formatDuration(walkingMinutes(plan.routeMetres))} of walking, drawn on the map`,
    );
    const file = new File([blob], 'draw-route.png', { type: 'image/png' });
    if (await shareFile(file, routeName(plan))) return;
    download(file, file.name);
    toast('Saved draw-route.png.');
  } catch {
    toast("Couldn't make the picture. Try again once the map has finished loading.");
  }
}

const actions: Record<string, (target: HTMLElement) => void> = {
  'draw-mode': () => setDrawMode(true),
  'move-mode': () => setDrawMode(false),
  heart: () => place(heart(), 0.72),
  star: () => place(star(), 0.78),
  letters: () => {
    state.lettersOpen = !state.lettersOpen;
    render();
    if (state.lettersOpen) viewEl.querySelector<HTMLInputElement>('.letters input')?.focus();
  },
  undo: () => mapView.undo(),
  clear: () => {
    state.hint = '';
    state.error = '';
    mapView.clear();
  },
  route: () => void makeRoute(),
  fit: () => void findBetterFit(),
  pick: (target) => {
    state.picked = Number(target.dataset.index);
    show(state.options[state.picked].plan, false);
    render();
  },
  gpx: () => void sendGpx(),
  share: () => void shareLink(),
  picture: () => void savePicture(),
  change: () => {
    // Carry on from the drawing that is on screen, moved or not.
    const plan = shown();
    forgetRoute();
    if (plan) mapView.setLine(plan.drawing);
    measure(mapView.line);
    state.drawMode = true;
    setStage('draw');
    render();
  },
};

viewEl.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-do]');
  if (target && !target.hasAttribute('disabled')) actions[target.dataset.do!]?.(target);
});
viewEl.addEventListener('input', (event) => {
  const input = event.target as HTMLInputElement;
  if (input.name === 'text') state.letters = input.value;
});
viewEl.addEventListener('submit', (event) => {
  event.preventDefault();
  place(word(state.letters), 0.9, letterCount(state.letters));
});

mapView.onDrawingChange(() => {
  // Any change to the drawing makes the old route stale.
  if (state.asDrawn) forgetRoute();
  measure(mapView.line);
  state.error = '';
  if (state.stage !== 'draw') setStage('draw');
  render();
});

render();
void mapView.ready.then(() => {
  // A link that carries a drawing opens straight onto its route.
  const shared = fromHash(location.hash);
  if (!shared) return;
  mapView.setLine(shared);
  measure(shared);
  mapView.fit(shared, panelBox(), false);
  void makeRoute();
});
