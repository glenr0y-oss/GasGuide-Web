// Address search via Nominatim (OpenStreetMap's geocoder).
//
// Its usage policy (https://operations.osmfoundation.org/policies/nominatim/)
// shapes everything here:
//   - Search only when the user asks (Enter / Search). Autocomplete — a
//     request per keystroke — is not allowed.
//   - At most 1 request per second for the WHOLE app, summed over every user.
//     We space our own requests out; at real scale that limit means moving to
//     a paid geocoder (LocationIQ, OpenCage, Mapbox) — swap SEARCH_URL here.
//   - Identify the app: browsers send a Referer automatically, which the
//     policy accepts for web apps.
//   - Cache results, and keep the "© OpenStreetMap contributors" credit on
//     the map.
// Searches look ~50 mi around the driver first (a bounded viewbox) and only
// widen to the whole US when nothing matches nearby — so "Main St" finds the
// one in town, not the most famous one in the country.

import { haversineMiles } from '../utils/geo';

export const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const MIN_INTERVAL_MS = 1100; // a little over 1 s, for clock slop
export const MIN_QUERY_LENGTH = 3;
export const NEARBY_RADIUS_MILES = 50;
const CACHE_LIMIT = 50;

export function normalizeQuery(query) {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

const MILES_PER_DEGREE_LAT = 69.0;

/**
 * A box roughly `radiusMiles` out from a point in every direction, as
 * Nominatim's viewbox wants it: west, south, east, north. (A box, not a
 * circle: its corners reach ~1.4x further. Results get real distances below.)
 */
export function areaAround({ lat, lng }, radiusMiles = NEARBY_RADIUS_MILES) {
  const dLat = radiusMiles / MILES_PER_DEGREE_LAT;
  const dLng = radiusMiles / (MILES_PER_DEGREE_LAT * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  return { west: lng - dLng, south: lat - dLat, east: lng + dLng, north: lat + dLat };
}

export function buildSearchUrl(query, { area } = {}) {
  const params = new URLSearchParams({
    q: query.trim().replace(/\s+/g, ' '),
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'us', // GasGuide prices in $/gal; keep results in the US
    addressdetails: '0',
  });
  if (area) {
    const box = [area.west, area.south, area.east, area.north].map((n) => n.toFixed(4)).join(',');
    params.set('viewbox', box);
    params.set('bounded', '1'); // only inside the box — the "nearby" search
  }
  return `${SEARCH_URL}?${params}`;
}

/**
 * Nominatim JSON → [{ id, label, shortLabel, detail, lat, lng, milesAway }],
 * skipping junk rows. milesAway is straight-line from `from` (null without it).
 */
export function parseResults(json, from = null) {
  if (!Array.isArray(json)) return [];
  return json
    .map((row) => {
      const label = row.display_name ?? '';
      const parts = label.split(',').map((part) => part.trim()).filter(Boolean);
      const lat = parseFloat(row.lat);
      const lng = parseFloat(row.lon);
      return {
        id: String(row.place_id ?? `${row.lat},${row.lon}`),
        label,
        shortLabel: parts.slice(0, 2).join(', '),
        detail: parts.slice(2, 4).join(', '),
        lat,
        lng,
        milesAway:
          from && Number.isFinite(lat) && Number.isFinite(lng)
            ? haversineMiles(from.lat, from.lng, lat, lng)
            : null,
      };
    })
    .filter((r) => r.label && Number.isFinite(r.lat) && Number.isFinite(r.lng));
}

function abortableWait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

export function createPlaceSearch({
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  wait = abortableWait,
} = {}) {
  const cache = new Map();
  let lastRequestAt = -Infinity;

  async function request(query, { area, from, signal }) {
    // ~0.1° (~7 mi) location grid, so the nearby cache survives small moves.
    const where = area ? `${from.lat.toFixed(1)},${from.lng.toFixed(1)}` : 'us';
    const key = `${where}|${normalizeQuery(query)}`;
    if (cache.has(key)) return cache.get(key);

    const sinceLast = now() - lastRequestAt;
    if (sinceLast < MIN_INTERVAL_MS) await wait(MIN_INTERVAL_MS - sinceLast, signal);
    lastRequestAt = now();

    const response = await fetchImpl(buildSearchUrl(query, { area }), {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Search failed: HTTP ${response.status}`);
    const results = parseResults(await response.json(), from);

    cache.set(key, results);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return results;
  }

  /**
   * Nearby first: with the driver's location, search ~50 mi around them and
   * only widen to the whole US when nothing turns up there. Returns
   * { results, scope } — scope is 'nearby' | 'wide' — so the screen can say
   * which it's showing. Without a location it's a plain US-wide search.
   */
  return async function searchPlaces(query, { signal, near = null } = {}) {
    if (normalizeQuery(query).length < MIN_QUERY_LENGTH) return { results: [], scope: 'none' };

    if (near) {
      const nearby = await request(query, { area: areaAround(near), from: near, signal });
      if (nearby.length) {
        return { results: [...nearby].sort((a, b) => a.milesAway - b.milesAway), scope: 'nearby' };
      }
    }
    const wide = await request(query, { area: null, from: near, signal });
    return { results: wide, scope: 'wide' };
  };
}

export const searchPlaces = createPlaceSearch();
