import { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { ScatterplotLayer, PathLayer, PolygonLayer } from '@deck.gl/layers';
import type { PickingInfo } from '@deck.gl/core';
import * as turf from '@turf/turf';
import type { Aircraft } from '../types/aircraft';

interface MapViewProps {
  /** Live aircraft positions to render on the map. Re-renders the aircraft layer whenever this changes. */
  aircraft: Aircraft[];

  /** Called whenever the set of aircraft inside the active geofence changes,
   *  so the parent (App) can display it in a side panel. */
  onGeofenceAircraftChange: (aircraft: Aircraft[]) => void;

  /** Called whenever a geofence is drawn or cleared, so the parent knows
   *  whether to show the status panel at all (independent of aircraft count). */
  onGeofenceActiveChange: (active: boolean) => void;
}

// A closed polygon geofence, or null if none has been drawn yet.
// Stored as plain [lng, lat] point arrays rather than a full GeoJSON object,
// since that's simpler to build incrementally while the user is clicking.
type GeofencePoints = [number, number][];

/**
 * Renders the full-screen MapLibre map, the deck.gl overlay showing live
 * aircraft, and the geofence drawing tool that lets a user outline an area
 * and see, in real time, which aircraft fall inside it (using turf.js for
 * the point-in-polygon check).
 *
 * State is split into three concerns:
 *  - `selected`      — hover tooltip state (which aircraft, where on screen)
 *  - `isDrawing` / `drawPoints` — the in-progress geofence being drawn
 *  - `geofence`       — the finalized geofence polygon, once drawing is done
 */
export default function MapView({ aircraft, onGeofenceAircraftChange, onGeofenceActiveChange }: MapViewProps) {
  // Reference to the DOM element MapLibre will render into
  const mapContainer = useRef<HTMLDivElement>(null);

  // Reference to the MapLibre map instance itself, persisted across renders
  // so we don't recreate the map every time this component re-renders
  const mapRef = useRef<maplibregl.Map | null>(null);

  // Reference to the deck.gl overlay, so later effects can push updated
  // layers into it without needing to recreate the whole map
  const overlayRef = useRef<MapboxOverlay | null>(null);

  // Currently hovered aircraft + the screen position to render its tooltip at.
  // Null when the cursor isn't over any aircraft.
  const [selected, setSelected] = useState<{ aircraft: Aircraft; x: number; y: number } | null>(null);

  // Whether the user is actively placing geofence points right now (i.e.
  // "Draw Geofence" has been clicked but "Finish" hasn't yet)
  const [isDrawing, setIsDrawing] = useState(false);

  // Points placed so far while drawing (not yet closed into a polygon).
  // Cleared once drawing finishes or is cancelled.
  const [drawPoints, setDrawPoints] = useState<GeofencePoints>([]);

  // The finalized geofence polygon, once "Finish" has been clicked.
  // Null means no geofence is currently active — this is the source of
  // truth for both rendering the polygon and running the point-in-polygon check.
  const [geofence, setGeofence] = useState<GeofencePoints | null>(null);

  /**
   * Effect: Initialize the map and deck.gl overlay exactly once, on mount.
   * Empty dependency array ensures this never re-runs on prop/state changes —
   * only the layers themselves get updated afterward (see buildLayers below),
   * not the map instance.
   */
  useEffect(() => {
    // Guard against double-initialization (e.g. React StrictMode double-invoke in dev)
    if (!mapContainer.current || mapRef.current) return;

    const apiKey = import.meta.env.VITE_MAPTILER_KEY;

    mapRef.current = new maplibregl.Map({
      container: mapContainer.current,
      style: `https://api.maptiler.com/maps/streets-v2-dark/style.json?key=${apiKey}`,
      center: [-114.5, 53.5], // [lng, lat] — roughly centered on Alberta
      zoom: 5,
    });

    // Standard zoom/pan/compass control, top-right corner
    mapRef.current.addControl(new maplibregl.NavigationControl(), 'top-right');

    // Create the deck.gl overlay with no layers yet (populated once aircraft
    // data / geofence state is available) and attach it to the MapLibre map.
    // The cast is needed because MapboxOverlay's TS types target Mapbox GL
    // specifically, but it's fully compatible with MapLibre at runtime.
    overlayRef.current = new MapboxOverlay({ layers: [] });
    mapRef.current.addControl(overlayRef.current as unknown as maplibregl.IControl);

    // Cleanup: destroy the map when this component unmounts, so we don't
    // leak WebGL contexts (e.g. during hot-reload in development)
    return () => {
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  /**
   * Effect: Handles clicks on the map while in drawing mode — each click
   * adds a new vertex to the in-progress geofence polygon. The listener is
   * registered/unregistered every time `isDrawing` toggles, so map clicks
   * are completely ignored outside of drawing mode (e.g. normal panning
   * doesn't accidentally add geofence points).
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isDrawing) return;

    const handleClick = (e: maplibregl.MapMouseEvent) => {
      setDrawPoints((prev) => [...prev, [e.lngLat.lng, e.lngLat.lat]]);
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [isDrawing]);

  /**
   * Effect: Determines which aircraft currently fall inside the active
   * geofence, using turf's point-in-polygon check, and reports that list
   * up to the parent component via onGeofenceAircraftChange (so it can be
   * shown in a side panel outside this component). Re-runs whenever the
   * aircraft data refreshes (new positions) or the geofence itself changes
   * (drawn, redrawn, or cleared).
   */
  useEffect(() => {
    onGeofenceActiveChange(geofence !== null);

    if (!geofence) {
      onGeofenceAircraftChange([]);
      return;
    }

    // turf requires a closed ring (first and last point identical) to treat
    // the points as a valid polygon boundary
    const ring = [...geofence, geofence[0]];
    const polygon = turf.polygon([ring]);

    const inside = aircraft.filter((a) =>
      turf.booleanPointInPolygon(turf.point([a.longitude, a.latitude]), polygon)
    );

    onGeofenceAircraftChange(inside);
  }, [aircraft, geofence, onGeofenceAircraftChange, onGeofenceActiveChange]);

  /**
   * Builds the full set of deck.gl layers to render on any given frame:
   *  1. The aircraft layer (always present, colored by status)
   *  2. The in-progress drawing preview (points + connecting line), only
   *     while actively drawing
   *  3. The finalized geofence polygon, if one has been drawn
   *
   * Wrapped in useCallback so the returned function reference only changes
   * when one of its actual dependencies changes — this is what the layer-push
   * effect below relies on to know when to call setProps() again.
   */
  const buildLayers = useCallback(() => {
    // Precompute which aircraft are currently inside the geofence, so the
    // aircraft layer below can color them differently. Duplicated from the
    // effect above rather than shared, since this needs to run synchronously
    // as part of building the render layers, not as a separate side effect.
    let insideIds = new Set<string>();
    if (geofence) {
      const ring = [...geofence, geofence[0]];
      const polygon = turf.polygon([ring]);
      insideIds = new Set(
        aircraft
          .filter((a) => turf.booleanPointInPolygon(turf.point([a.longitude, a.latitude]), polygon))
          .map((a) => a.icao24)
      );
    }

    const aircraftLayer = new ScatterplotLayer<Aircraft>({
      id: 'aircraft-layer',
      data: aircraft,
      getPosition: (d) => [d.longitude, d.latitude],
      getRadius: 6,
      radiusUnits: 'pixels', // fixed screen-space size, so dots don't grow/shrink with zoom
      // Priority: inside geofence (red) > on ground (gray) > airborne (cyan)
      getFillColor: (d) =>
        insideIds.has(d.icao24) ? [255, 60, 60] : d.onGround ? [150, 150, 150] : [0, 200, 255],
      pickable: true, // enables the hover tooltip below
      onHover: (info: PickingInfo<Aircraft>) => {
        setSelected(info.object ? { aircraft: info.object, x: info.x, y: info.y } : null);
      },
      updateTriggers: {
        // deck.gl only recomputes accessor functions (like getFillColor)
        // when it detects a relevant change; since insideIds is computed
        // from `geofence` but isn't part of the `data` array itself, deck.gl
        // has no way to know it needs to re-run getFillColor without this
        // explicit trigger tied to the geofence value
        getFillColor: [geofence],
      },
    });

    const layers = [aircraftLayer];

    // While actively drawing: render the placed vertex points in yellow,
    // plus a connecting line between them, as a live visual preview of the
    // polygon being built before it's finalized
    if (isDrawing && drawPoints.length > 0) {
      layers.push(
        new ScatterplotLayer({
          id: 'draw-points',
          data: drawPoints,
          getPosition: (d) => d,
          getRadius: 5,
          radiusUnits: 'pixels',
          getFillColor: [255, 200, 0],
        }) as unknown as ScatterplotLayer<Aircraft>
      );

      // Only draw the connecting line once there are at least 2 points
      if (drawPoints.length > 1) {
        layers.push(
          new PathLayer({
            id: 'draw-line',
            data: [{ path: drawPoints }],
            getPath: (d: { path: GeofencePoints }) => d.path,
            getColor: [255, 200, 0],
            getWidth: 2,
            widthUnits: 'pixels',
          }) as unknown as ScatterplotLayer<Aircraft>
        );
      }
    }

    // The finalized geofence, rendered as a translucent red polygon fill
    // with a solid red outline, so it's visually distinct from the yellow
    // in-progress drawing preview above
    if (geofence) {
      layers.push(
        new PolygonLayer({
          id: 'geofence-polygon',
          data: [{ polygon: geofence }],
          getPolygon: (d: { polygon: GeofencePoints }) => d.polygon,
          getFillColor: [255, 60, 60, 40], // low alpha so aircraft underneath remain visible
          getLineColor: [255, 60, 60, 200],
          getLineWidth: 2,
          lineWidthUnits: 'pixels',
        }) as unknown as ScatterplotLayer<Aircraft>
      );
    }

    return layers;
  }, [aircraft, geofence, isDrawing, drawPoints]);

  /**
   * Effect: Pushes the current set of layers (from buildLayers) into the
   * deck.gl overlay any time the underlying data changes. setProps() updates
   * the existing overlay in place rather than recreating it, which is what
   * makes the map feel "live" — new aircraft positions or geofence edits
   * appear without any flicker or full re-render of the map itself.
   */
  useEffect(() => {
    if (!overlayRef.current) return;
    overlayRef.current.setProps({ layers: buildLayers() });
  }, [buildLayers]);

  /** Starts a new geofence drawing session, discarding any previous geofence. */
  const startDrawing = () => {
    setGeofence(null); // clear any existing geofence when starting a new one
    setDrawPoints([]);
    setIsDrawing(true);
  };

  /**
   * Finalizes the in-progress geofence into `geofence` state, provided at
   * least 3 points have been placed (the minimum needed to form a polygon).
   * If fewer than 3 points were placed, drawing simply ends with no geofence
   * created — this shouldn't normally happen since the "Finish" button is
   * disabled below that threshold, but the check is kept here as a safeguard.
   */
  const finishDrawing = () => {
    if (drawPoints.length >= 3) {
      setGeofence(drawPoints);
    }
    setIsDrawing(false);
    setDrawPoints([]);
  };

  /** Removes the current geofence entirely and exits drawing mode, if active. */
  const clearGeofence = () => {
    setGeofence(null);
    setIsDrawing(false);
    setDrawPoints([]);
  };

  return (
    <div
      ref={mapContainer}
      style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
    >
      {/* Drawing toolbar — button set changes depending on current drawing state:
          idle (no geofence) -> "Draw Geofence"
          idle (geofence exists) -> "Redraw Geofence" + "Clear Geofence"
          actively drawing -> "Finish (n points)", disabled until 3+ points placed */}
      <div
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          zIndex: 10,
          display: 'flex',
          gap: 8,
        }}
      >
        {!isDrawing && (
          <button onClick={startDrawing}>
            {geofence ? 'Redraw Geofence' : 'Draw Geofence'}
          </button>
        )}
        {isDrawing && (
          <button onClick={finishDrawing} disabled={drawPoints.length < 3}>
            Finish ({drawPoints.length} point{drawPoints.length === 1 ? '' : 's'})
          </button>
        )}
        {geofence && !isDrawing && <button onClick={clearGeofence}>Clear Geofence</button>}
      </div>

      {/* Aircraft hover tooltip — plain positioned div rather than a deck.gl
          feature, since it's simpler to style and doesn't need WebGL.
          zIndex ensures it renders above the map/deck.gl canvases. */}
      {selected && (
        <div
          style={{
            position: 'absolute',
            left: selected.x + 12,
            top: selected.y + 12,
            background: 'rgba(20, 20, 20, 0.9)',
            color: 'white',
            padding: '8px 12px',
            borderRadius: 6,
            fontSize: 13,
            fontFamily: 'sans-serif',
            pointerEvents: 'none', // so the tooltip never blocks map interaction underneath it
            whiteSpace: 'nowrap',
            zIndex: 10,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{selected.aircraft.callsign}</div>
          <div>Altitude: {selected.aircraft.altitude != null ? `${Math.round(selected.aircraft.altitude)} m` : 'N/A'}</div>
          {/* Velocity from OpenSky is in m/s; ×3.6 converts to km/h for readability */}
          <div>Speed: {selected.aircraft.velocity != null ? `${Math.round(selected.aircraft.velocity * 3.6)} km/h` : 'N/A'}</div>
          <div>Status: {selected.aircraft.onGround ? 'On ground' : 'Airborne'}</div>
        </div>
      )}
    </div>
  );
}