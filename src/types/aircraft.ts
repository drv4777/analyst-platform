/**
 * OpenSky returns each aircraft as a fixed-length array of values (not an
 * object), so this is defined as a tuple type rather than an interface —
 * tuples are real arrays under the hood, which is required for the array
 * destructuring used in parseAircraftState() below to type-check correctly.
 *
 * Field order and meaning documented at:
 * https://openskynetwork.github.io/opensky-api/rest.html
 */
export type RawAircraftState = [
  icao24: string,           // unique 24-bit ICAO address, effectively the aircraft's ID
  callsign: string | null,  // flight number / callsign, often padded with whitespace
  originCountry: string,
  timePosition: number | null, // unix timestamp of last position update
  lastContact: number,         // unix timestamp of last contact of any kind
  longitude: number | null,
  latitude: number | null,
  altitude: number | null,  // barometric altitude, in meters
  onGround: boolean,
  velocity: number | null,  // ground speed, in meters/second
  heading: number | null,   // true track, in degrees (0 = north, clockwise)
  verticalRate: number | null,
  ...rest: unknown[] // OpenSky returns additional fields after this (squawk, geo altitude, etc.) — not needed for this project
];

/**
 * The cleaned-up shape used throughout the rest of the app, once a raw
 * OpenSky tuple has been parsed and validated. This is what components
 * like MapView actually work with — they never touch RawAircraftState directly.
 */
export interface Aircraft {
  icao24: string;
  callsign: string;
  longitude: number;
  latitude: number;
  altitude: number | null; // meters
  velocity: number | null; // m/s
  heading: number | null;
  onGround: boolean;
}

/**
 * Converts one raw OpenSky tuple into a clean Aircraft object.
 * Returns null for aircraft with no position data, since those can't be
 * plotted on the map and should be filtered out by the caller.
 */
export function parseAircraftState(raw: RawAircraftState): Aircraft | null {
  // Destructure only the fields we care about; skipped positions (the blanks
  // between commas) correspond to originCountry, timePosition, and lastContact
  const [icao24, callsign, , , , longitude, latitude, altitude, onGround, velocity, heading] = raw;

  // Skip aircraft with no position — can't plot them
  if (longitude == null || latitude == null) return null;

  return {
    icao24,
    // OpenSky pads callsigns with trailing spaces; trim and fall back to a
    // placeholder if the field is missing entirely
    callsign: callsign?.trim() || 'Unknown',
    longitude,
    latitude,
    altitude,
    velocity,
    heading,
    onGround,
  };
}