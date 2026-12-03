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

export const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const MIN_INTERVAL_MS = 1100; // a little over 1 s, for clock slop
export const MIN_QUERY_LENGTH = 3;
const CACHE_LIMIT = 50;

export function normalizeQuery(query) {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildSearchUrl(query) {
  const params = new URLSearchParams({
    q: query.trim().replace(/\s+/g, ' '),
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'us', // GasGuide prices in $/gal; keep results in the US
    addressdetails: '0',
  });
  return `${SEARCH_URL}?${params}`;
}

/** Nominatim JSON → [{ id, label, shortLabel, lat, lng }], skipping junk rows. */
export function parseResults(json) {
  if (!Array.isArray(json)) return [];
  return json
    .map((row) => ({
      id: String(row.place_id ?? `${row.lat},${row.lon}`),
      label: row.display_name ?? '',
      shortLabel: (row.display_name ?? '').split(',').slice(0, 2).join(',').trim(),
      lat: parseFloat(row.lat),
      lng: parseFloat(row.lon),
    }))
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

  return async function searchPlaces(query, { signal } = {}) {
    const key = normalizeQuery(query);
    if (key.length < MIN_QUERY_LENGTH) return [];
    if (cache.has(key)) return cache.get(key);

    const sinceLast = now() - lastRequestAt;
    if (sinceLast < MIN_INTERVAL_MS) await wait(MIN_INTERVAL_MS - sinceLast, signal);
    lastRequestAt = now();

    const response = await fetchImpl(buildSearchUrl(query), {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Search failed: HTTP ${response.status}`);
    const results = parseResults(await response.json());

    cache.set(key, results);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return results;
  };
}

export const searchPlaces = createPlaceSearch();
