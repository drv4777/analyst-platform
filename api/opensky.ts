// Vercel serverless function — proxies requests to OpenSky's API server-side,
// since CORS restrictions only apply to browser requests, not server-to-server
// ones. This replaces the Vite dev-only proxy for production use.
import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { lamin, lomin, lamax, lomax } = req.query;

  const url = `https://opensky-network.org/api/states/all?lamin=${lamin}&lomin=${lomin}&lamax=${lamax}&lomax=${lomax}`;

  try {
    const openSkyRes = await fetch(url);

    // Guard against non-JSON responses (e.g. OpenSky returning an HTML error
    // page or empty body), which would otherwise crash res.json() below
    const text = await openSkyRes.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      console.error('OpenSky returned non-JSON response:', text.slice(0, 200));
      return res.status(502).json({ error: 'OpenSky returned an unexpected response' });
    }

    res.status(openSkyRes.status).json(data);
  } catch (err) {
    console.error('Proxy fetch failed:', err);
    res.status(500).json({ error: 'Failed to reach OpenSky API' });
  }
}