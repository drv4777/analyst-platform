# Analyst Platform (MVP)

A live aircraft-tracking dashboard built to demonstrate the core patterns behind analyst-facing geospatial visualization tools: turning raw multi-entity telemetry into a map an operator can read at a glance, with real-time geofence alerting.

Built as a focused portfolio project targeting the MapLibre GL JS / deck.gl / turf.js stack.

## What it does

- Tracks live aircraft positions over Alberta, refreshed every 15 seconds from OpenSky Network's public API
- Renders each aircraft as a point on a MapLibre basemap via a deck.gl `ScatterplotLayer`, color-coded by status (airborne vs. on ground)
- Hover any aircraft to see its callsign, altitude, speed, and ground status
- Draw a custom geofence polygon directly on the map — aircraft currently inside it are highlighted in real time, with a live count and list shown in a side panel
- Geofence detection uses turf.js's point-in-polygon check, re-evaluated on every data refresh

## Tech stack

- **React + TypeScript**, scaffolded with Vite
- **MapLibre GL JS** — base map rendering
- **deck.gl** (`@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/mapbox`) — high-performance data layers (aircraft points, geofence polygon, drawing preview), connected to the MapLibre map via `MapboxOverlay`
- **turf.js** — client-side spatial operations (point-in-polygon geofence checks)
- **OpenSky Network API** — free, public source of live aircraft state vectors
- **MapTiler** — basemap tile/style provider

## How it works

- `useAircraftData` polls OpenSky's public API on a fixed interval, parses the raw state-vector response into a clean `Aircraft[]` array, and exposes loading/error state alongside the data.
- `MapView` owns the MapLibre map instance and a deck.gl `MapboxOverlay` attached to it as a control. Two effects keep things in sync: one initializes the map exactly once on mount, the other rebuilds and pushes updated deck.gl layers (`aircraftLayer`, the in-progress drawing preview, and the finalized geofence polygon) any time the underlying data changes.
- The geofence tool is a custom-built interaction rather than a drawing plugin: clicking "Draw Geofence" registers a map click listener that appends each click as a new polygon vertex; "Finish" closes the polygon into state once at least 3 points are placed.
- On every aircraft data refresh (or geofence change), a `turf.booleanPointInPolygon` check runs against every tracked aircraft to determine which are currently inside the geofence. Matching aircraft are colored differently on the map and reported up to `App` for the side panel.

## Setup

1. Clone this repository and install dependencies:

   ```bash
   git clone https://github.com/drv4777/analyst-platform.git
   cd analyst-platform
   npm install
   ```

2. Get a free MapTiler API key at [maptiler.com](https://www.maptiler.com), then create a `.env` file in the project root:

   ```
   VITE_MAPTILER_KEY=your_key_here
   ```

3. Run the dev server:
   ```bash
   npm run dev
   ```

No OpenSky API key is required — the public endpoint used here doesn't require authentication for anonymous, rate-limited use.

## Design notes / trade-offs

- **Vite dev proxy for OpenSky requests** — OpenSky's API doesn't send permissive CORS headers, so browser requests to it directly are blocked. In development, requests are routed through Vite's built-in proxy (see `vite.config.ts`, path `/opensky-api`) so the browser sees a same-origin request. **This proxy only exists in local development** — a production deployment needs a small serverless function (e.g. a Vercel/Netlify function) to perform the same server-side passthrough, since CORS is a browser-enforced restriction that doesn't apply to server-to-server requests. This is the one piece not yet built for a live deployment.
- **Custom geofence drawing rather than a plugin** — `mapbox-gl-draw` is the common off-the-shelf option, but has known compatibility rough edges with MapLibre specifically. A small custom click-to-place-vertices interaction was built directly on top of MapLibre's click events and deck.gl's `PathLayer`/`PolygonLayer` instead, keeping the geofence feature fully self-contained and dependency-light.
- **Rate-limit handling** — OpenSky's anonymous tier throttles aggressively. A 429 response is handled distinctly from other errors: rather than clearing the map, the last-known aircraft positions stay on screen with a non-alarming status message, and the next scheduled poll simply retries.
- **Alberta bounding box** — chosen for a workable balance of real air traffic density (Calgary and Edmonton both have meaningful traffic) without the visual clutter of a busier airspace like Europe or the US East Coast, where the geofence-in/out effect is harder to see clearly in a demo.

## Possible future improvements

- Deploy with a serverless proxy function, replacing the dev-only Vite proxy
- H3 hexagon aggregation for entity density visualization
- Heatmap layer as an alternative view mode
- Time-series playback / historical replay of a time window
- Before/after comparison view (two synced map panels or a slider)
- Side charts (D3 or Plotly) showing altitude/speed distribution or entity counts over time
- Multiple simultaneous geofences

## License

MIT
