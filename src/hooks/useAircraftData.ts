import { useEffect, useRef, useState } from 'react';
import { type Aircraft, type RawAircraftState, parseAircraftState } from '../types/aircraft';

// Bounding box roughly covering Alberta, with a small buffer so aircraft
// near the border (e.g. approaching Calgary/Edmonton from outside the province) still show
const ALBERTA_BBOX = {
  lamin: 48.5,
  lamax: 60.5,
  lomin: -120.5,
  lomax: -109.5,
};

const POLL_INTERVAL_MS = 60000; // OpenSky's public API is rate-limited; 60s is a safe interval

/**
 * Polls OpenSky Network's public API for live aircraft positions within the
 * Alberta bounding box, refreshing on a fixed interval. Returns the current
 * aircraft list along with loading/error state for the UI to react to.
 *
 * Note: requests go through Vite's dev proxy (see vite.config.ts, "/opensky-api"),
 * since OpenSky's API doesn't send permissive CORS headers and would otherwise
 * be blocked by the browser when called directly from the app's origin.
 */
export function useAircraftData() {
  const [aircraft, setAircraft] = useState<Aircraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Holds the interval ID so it can be cleared on unmount; stored in a ref
  // rather than a plain variable so it survives re-renders without being reset
  const intervalRef = useRef<number | null>(null);

  useEffect(() => {
    async function fetchAircraft() {
      try {
        const { lamin, lamax, lomin, lomax } = ALBERTA_BBOX;

        // Hits the local Vite proxy path, not OpenSky directly — see note above
        const url = `/opensky-api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;

        const res = await fetch(url);

        // Handle rate limiting specifically, with a clearer message than a raw
        // status code — OpenSky's anonymous tier throttles fairly easily, and
        // a 429 here is expected occasionally rather than a real failure
        if (res.status === 429) {
          setError('Aircraft data temporarily rate-limited — will retry shortly.');
          return; // skip this cycle, keep the last-known aircraft positions on screen
        }

        if (!res.ok) throw new Error(`OpenSky API error: ${res.status}`);

        const data = await res.json();

        // OpenSky returns aircraft under a "states" key; falls back to an
        // empty array if the field is missing (e.g. no aircraft currently in view)
        const rawStates: RawAircraftState[] = data.states || [];

        // Convert each raw tuple into a clean Aircraft object, dropping any
        // entries that failed to parse (e.g. missing position data)
        const parsed = rawStates
          .map(parseAircraftState)
          .filter((a): a is Aircraft => a !== null);

        setAircraft(parsed);
        setError(null); // clear any previous error now that a fetch succeeded
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch aircraft data');
      } finally {
        // Only matters on the very first fetch — subsequent polls don't
        // need to re-trigger a "loading" state in the UI
        setLoading(false);
      }
    }

    fetchAircraft(); // fetch immediately on mount, rather than waiting for the first interval tick

    // Then keep polling on a fixed interval to keep aircraft positions current
    intervalRef.current = window.setInterval(fetchAircraft, POLL_INTERVAL_MS);

    // Cleanup: stop polling when the component using this hook unmounts,
    // to avoid fetching in the background after the map is no longer shown
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []); // empty deps: this setup should only run once, not on every re-render

  return { aircraft, error, loading };
}