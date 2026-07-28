// Vercel serverless function — proxies requests to OpenSky's API server-side,
// since CORS restrictions only apply to browser requests, not server-to-server
// ones. This replaces the Vite dev-only proxy for production use.
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { lamin, lomin, lamax, lomax } = req.query;

  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;

  try {
    const openSkyRes = await fetch(url);
    const data = await openSkyRes.json();

    // Forward OpenSky's status code (e.g. 429 on rate limit) so the frontend's
    // existing error handling in useAircraftData.ts still works unchanged
    res.status(openSkyRes.status).json(data);
  } catch (err) {
    res.status(500).json({ error: 'Failed to reach OpenSky API' });
  }
}