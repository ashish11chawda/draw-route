# draw-route

Draw a shape on a map and get a walking route on real streets in that shape. Draw a heart over
your city, get a route you can walk that looks like one.

- Draw with a finger or the mouse, or place a ready-made heart, star or letters.
- See the route over your drawing, with distance, walking time and a "how close" score.
- "Find a better fit" tries nearby spots, small turns and sizes, and offers the best three.
- Take it with you: GPX file for running apps, a share link, a picture to post.

There is no backend. The street network is built in the browser from the same vector tiles that
draw the map.

## Run it

Needs Node 24.

```bash
npm install
npm run dev          # the app, on localhost
npm test             # unit tests
npm run build        # type-check, then build to dist/
npm run try:cities   # live check: heart, star and "HI" in Bengaluru and Pune
```

`try:cities` fetches real tiles, prints the numbers and writes pictures to `out/`.
`WIDTH_M=4000 npm run try:cities` changes the shape width; `npm run try:cities heart` runs one shape.

## How it works

1. **Streets from tiles** (`src/core/tiles.ts`, `network.ts`). Walkable lines come from the
   `transportation` layer of the OpenFreeMap tiles. Tiles hold drawn lines, not a network, so
   junctions are found by geometry: points that meet join, a line end touching another line
   joins it, and lines that cross on the same level get a junction. A bridge does not join the
   road under it. Motorways, railways, indoor ways and private or no-foot ways are left out.
2. **Route** (`route.ts`). Points are picked along the drawing. Each gets a few candidate
   junctions, and one pass picks the set that keeps the whole route close to the line. Streets
   cost more the further they run from the drawing.
3. **Tidy** (`detours.ts`). Dead-end spurs and loops round a block are cut when they cost more
   walking than they add to the shape.
4. **Score** (`score.ts`). The average gap between drawing and route, both ways, against the
   size of the shape. 80 and up reads as very close, under 50 as hard to recognise.
5. **Better fit** (`fit.ts`). 375 shifts, turns and sizes are ranked with a cheap guess, the best
   12 are routed in full, and the best three different routes are offered. Runs in a worker.

`src/core` has no browser code and holds all the tests. `src/app` and `src/main.ts` are the screen.

## Limits

- Small drawings come out rough. Around 2 km across and up works; the app warns below 900 m.
- Rivers, railways, campuses and gated land force detours. A route is often 1.5 times the
  drawn length.
- The map cannot see gates, private lanes or unsafe roads. Check a route before you walk it.
- No place search yet: move the map, or use the locate button.
- Walking only.

## Data

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Tiles and
style by [OpenFreeMap](https://openfreemap.org), using the OpenMapTiles schema.

## Deploy

`.github/workflows/deploy.yml` builds and publishes `dist/` to GitHub Pages on every push to
`main`. Turn Pages on for the repository with "GitHub Actions" as the source.
