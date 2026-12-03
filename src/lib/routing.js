// Road distance between two points — the one place GasGuide asks for a
// driving route, so swapping providers is a one-file change.
//
// Provider: the public OSRM demo server (OpenStreetMap data). Fine while the
// app is being validated, NOT for launch: it's a best-effort demo with no
// guarantees that can be withdrawn at any time, it forbids heavy use, and a
// commercial product using it must stay free to use (never behind Pro) and
// credit it. Before launch, point ROUTER_URL at Mapbox Directions or a
// self-hosted OSRM. https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy

export const ROUTER_URL = 'https://router.project-osrm.org/route/v1/driving';
export const ROUTER_CREDIT = 'Driving route by OSRM · map data © OpenStreetMap contributors';

const METERS_PER_MILE = 1609.344;
const CACHE_LIMIT = 50;

export class RouteError extends Error {
  constructor(reason) {
    super(`No driving route: ${reason}`);
    this.name = 'RouteError';
    this.reason = reason;
  }
}

/** OSRM wants longitude first — the classic way to get a route in the ocean. */
export function buildRouteUrl(from, to) {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  return `${ROUTER_URL}/${coords}?overview=false&alternatives=false&steps=false`;
}

/** OSRM JSON → { miles, minutes } for the fastest route, or a RouteError. */
export function parseRoute(json) {
  if (!json || typeof json !== 'object') throw new RouteError('NoResponse');
  if (json.code !== 'Ok') throw new RouteError(json.code || 'Unknown');
  const route = json.routes?.[0];
  if (!route || !Number.isFinite(route.distance) || route.distance < 0) {
    throw new RouteError('NoRoute');
  }
  return {
    miles: route.distance / METERS_PER_MILE,
    minutes: Number.isFinite(route.duration) ? route.duration / 60 : null,
  };
}

// ~1 m precision, so dragging the pin a hair doesn't refetch the same route.
function cacheKey(from, to) {
  return [from.lat, from.lng, to.lat, to.lng].map((n) => n.toFixed(5)).join(',');
}

export function createRouter({ fetchImpl = (...args) => fetch(...args) } = {}) {
  const cache = new Map();

  return async function getRoadDistance(from, to, { signal } = {}) {
    const key = cacheKey(from, to);
    if (cache.has(key)) return cache.get(key);

    const response = await fetchImpl(buildRouteUrl(from, to), { signal });
    if (!response.ok) throw new RouteError(`HTTP ${response.status}`);
    const route = parseRoute(await response.json());

    cache.set(key, route);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    return route;
  };
}

export const getRoadDistance = createRouter();

/**
 * How a trip distance was measured, in words — every number on screen says
 * where it came from. source: 'road' | 'straight' | 'typed' | 'none'.
 */
export function distanceSourceLabel(source) {
  switch (source) {
    case 'road':
      return 'by road';
    case 'straight':
      return 'straight-line';
    case 'typed':
      return 'you typed';
    default:
      return '';
  }
}
