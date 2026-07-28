import { useState, useCallback } from 'react';
import { useAircraftData } from './hooks/useAircraftData';
import MapView from './components/MapView';
import type { Aircraft } from './types/aircraft';

/**
 * Root component. Owns the aircraft data feed (via useAircraftData) and the
 * geofence result state, then passes both down to MapView for rendering.
 * Deliberately kept thin — MapView owns all the map/deck.gl/drawing logic,
 * while App just wires the data together and renders the surrounding UI
 * (loading/error indicators, the geofence side panel).
 */
function App() {
  const { aircraft, error, loading } = useAircraftData();

  // Aircraft currently inside the drawn geofence. This is "reported up" from
  // MapView (which owns the actual geofence polygon and turf.js check) via
  // the onGeofenceAircraftChange callback, so App can render the results in
  // a panel outside of MapView without MapView needing to know anything
  // about how that panel looks.
  const [geofenceAircraft, setGeofenceAircraft] = useState<Aircraft[]>([]);

  // Whether a geofence is currently drawn at all — separate from the count,
  // so the panel can show an accurate "0 aircraft" state instead of just disappearing
  const [geofenceActive, setGeofenceActive] = useState(false);

  // Wrapped in useCallback so this function reference stays stable across
  // App re-renders. Without this, MapView would receive a new function prop
  // on every render, which would cause its internal effects (that depend on
  // onGeofenceAircraftChange) to re-run unnecessarily.
  const handleGeofenceAircraftChange = useCallback((inside: Aircraft[]) => {
    setGeofenceAircraft(inside);
  }, []);

  const handleGeofenceActiveChange = useCallback((active: boolean) => {
    setGeofenceActive(active);
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', margin: 0 }}>
      <MapView 
        aircraft={aircraft} 
        onGeofenceAircraftChange={handleGeofenceAircraftChange} 
        onGeofenceActiveChange={handleGeofenceActiveChange} 
      />

      {/* Simple loading/error indicators, positioned below the map's own
          toolbar (top: 60) so they don't overlap the "Draw Geofence" button */}
      {loading && <div style={{ position: 'absolute', top: 60, left: 10, color: 'white' }}>Loading aircraft…</div>}
      {error && <div style={{ position: 'absolute', top: 60, left: 10, color: 'red' }}>{error}</div>}

      {/* Now shown whenever a geofence exists, regardless of aircraft count,
          so users get clear feedback either way instead of the panel just vanishing */}
      {geofenceActive && (
        <div
          style={{
            position: 'absolute',
            top: 10,
            right: 10,
            zIndex: 10,
            background: 'rgba(20, 20, 20, 0.9)',
            color: 'white',
            padding: '12px 16px',
            borderRadius: 8,
            fontFamily: 'sans-serif',
            fontSize: 13,
            minWidth: 180,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 8 }}>
            {geofenceAircraft.length === 0
              ? 'No aircraft currently in geofence'
              : `${geofenceAircraft.length} aircraft in geofence`}
          </div>
          {geofenceAircraft.map((a) => (
            <div key={a.icao24}>{a.callsign}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;