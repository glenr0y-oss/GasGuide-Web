import { describe, expect, it, vi } from 'vitest';
import {
  ROUTER_URL,
  RouteError,
  buildRouteUrl,
  createRouter,
  distanceSourceLabel,
  parseRoute,
} from './routing';

const HOME = { lat: 41.765, lng: -72.674 };
const SHOP = { lat: 41.7, lng: -72.68 };

function okResponse(json) {
  return { ok: true, status: 200, json: async () => json };
}

const OSRM_OK = { code: 'Ok', routes: [{ distance: 16093.44, duration: 1260 }] };

describe('buildRouteUrl', () => {
  it('puts longitude before latitude, as OSRM requires', () => {
    expect(buildRouteUrl(HOME, SHOP)).toBe(
      `${ROUTER_URL}/-72.674,41.765;-72.68,41.7?overview=false&alternatives=false&steps=false`
    );
  });
});

describe('parseRoute', () => {
  it('converts meters to miles and seconds to minutes', () => {
    const { miles, minutes } = parseRoute(OSRM_OK);
    expect(miles).toBeCloseTo(10, 6);
    expect(minutes).toBe(21);
  });

  it('keeps a zero-length route (destination is where you are)', () => {
    expect(parseRoute({ code: 'Ok', routes: [{ distance: 0, duration: 0 }] }).miles).toBe(0);
  });

  it.each([
    ['NoRoute code', { code: 'NoRoute', routes: [] }, 'NoRoute'],
    ['NoSegment code', { code: 'NoSegment' }, 'NoSegment'],
    ['empty routes', { code: 'Ok', routes: [] }, 'NoRoute'],
    ['negative distance', { code: 'Ok', routes: [{ distance: -1 }] }, 'NoRoute'],
    ['not an object', null, 'NoResponse'],
  ])('rejects %s', (_, json, reason) => {
    expect(() => parseRoute(json)).toThrow(RouteError);
    try {
      parseRoute(json);
    } catch (err) {
      expect(err.reason).toBe(reason);
    }
  });

  it('reports minutes as null rather than inventing them', () => {
    expect(parseRoute({ code: 'Ok', routes: [{ distance: 1609.344 }] }).minutes).toBeNull();
  });
});

describe('getRoadDistance', () => {
  it('fetches the route once and reuses it for the same trip', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(OSRM_OK));
    const route = createRouter({ fetchImpl });
    const first = await route(HOME, SHOP);
    const again = await route({ lat: 41.765000001, lng: -72.674 }, SHOP);
    expect(first.miles).toBeCloseTo(10, 6);
    expect(again).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('fetches again when the pin really moves', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(OSRM_OK));
    const route = createRouter({ fetchImpl });
    await route(HOME, SHOP);
    await route(HOME, { lat: 41.71, lng: -72.68 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('throws on an HTTP error instead of returning a made-up distance', async () => {
    const route = createRouter({ fetchImpl: vi.fn().mockResolvedValue({ ok: false, status: 429 }) });
    await expect(route(HOME, SHOP)).rejects.toThrow('HTTP 429');
  });

  it('does not cache failures', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce(okResponse(OSRM_OK));
    const route = createRouter({ fetchImpl });
    await expect(route(HOME, SHOP)).rejects.toThrow();
    await expect(route(HOME, SHOP)).resolves.toMatchObject({ minutes: 21 });
  });

  it('passes the abort signal through', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(OSRM_OK));
    const controller = new AbortController();
    await createRouter({ fetchImpl })(HOME, SHOP, { signal: controller.signal });
    expect(fetchImpl.mock.calls[0][1].signal).toBe(controller.signal);
  });
});

describe('distanceSourceLabel', () => {
  it('names every source, and nothing for no distance yet', () => {
    expect(distanceSourceLabel('road')).toBe('by road');
    expect(distanceSourceLabel('straight')).toBe('straight-line');
    expect(distanceSourceLabel('typed')).toBe('you typed');
    expect(distanceSourceLabel('none')).toBe('');
  });
});
