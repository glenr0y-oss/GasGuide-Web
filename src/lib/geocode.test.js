import { describe, expect, it, vi } from 'vitest';
import {
  MIN_INTERVAL_MS,
  NEARBY_RADIUS_MILES,
  SEARCH_URL,
  areaAround,
  buildSearchUrl,
  createPlaceSearch,
  normalizeQuery,
  parseResults,
} from './geocode';

const NOMINATIM_ROWS = [
  { place_id: 11, display_name: '142 Cedar St, Newington, Hartford County, Connecticut', lat: '41.70', lon: '-72.68' },
  { place_id: 12, display_name: 'Cedar Street Park, Newington, Connecticut', lat: '41.701', lon: '-72.679' },
  { place_id: 13, display_name: 'Broken row', lat: 'not-a-number', lon: '-72' },
];

function okResponse(json) {
  return { ok: true, status: 200, json: async () => json };
}

/** A fake clock + wait so throttling is tested without real time passing. */
function fakeTime() {
  let t = 1_000_000;
  const waits = [];
  return {
    now: () => t,
    advance: (ms) => {
      t += ms;
    },
    wait: vi.fn(async (ms) => {
      waits.push(ms);
      t += ms;
    }),
    waits,
  };
}

describe('buildSearchUrl', () => {
  it('asks for a few US results as JSON', () => {
    const url = new URL(buildSearchUrl('  142   Cedar St  '));
    expect(`${url.origin}${url.pathname}`).toBe(SEARCH_URL);
    expect(url.searchParams.get('q')).toBe('142 Cedar St');
    expect(url.searchParams.get('format')).toBe('jsonv2');
    expect(url.searchParams.get('limit')).toBe('5');
    expect(url.searchParams.get('countrycodes')).toBe('us');
  });
});

describe('parseResults', () => {
  it('maps rows to places and drops rows without usable coordinates', () => {
    const places = parseResults(NOMINATIM_ROWS);
    expect(places).toHaveLength(2);
    expect(places[0]).toEqual({
      id: '11',
      label: '142 Cedar St, Newington, Hartford County, Connecticut',
      shortLabel: '142 Cedar St, Newington',
      detail: 'Hartford County, Connecticut',
      lat: 41.7,
      lng: -72.68,
      milesAway: null,
    });
  });

  it('treats anything but a list as no results', () => {
    expect(parseResults({ error: 'Unable to geocode' })).toEqual([]);
    expect(parseResults(null)).toEqual([]);
  });
});

describe('searchPlaces', () => {
  it('does not call the service for queries under 3 characters', async () => {
    const fetchImpl = vi.fn();
    const search = createPlaceSearch({ fetchImpl });
    await expect(search('ab')).resolves.toEqual({ results: [], scope: 'none' });
    await expect(search('   ')).resolves.toEqual({ results: [], scope: 'none' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('caches by normalized query, so repeating a search costs nothing', async () => {
    const time = fakeTime();
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(NOMINATIM_ROWS));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    await search('Cedar St Newington');
    await search('  cedar st   NEWINGTON ');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('keeps at least ~1 second between requests (policy: max 1 per second)', async () => {
    const time = fakeTime();
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(NOMINATIM_ROWS));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    await search('first place');
    time.advance(300);
    await search('second place');
    expect(time.waits).toEqual([MIN_INTERVAL_MS - 300]);
    time.advance(5000);
    await search('third place');
    expect(time.waits).toHaveLength(1); // no wait needed after a long gap
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('throws on an HTTP error and does not cache it', async () => {
    const time = fakeTime();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 403 })
      .mockResolvedValueOnce(okResponse(NOMINATIM_ROWS));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    await expect(search('cedar st')).rejects.toThrow('HTTP 403');
    await expect(search('cedar st')).resolves.toMatchObject({ scope: 'wide' });
    expect((await search('cedar st')).results).toHaveLength(2);
  });

  it('normalizes queries for the cache key', () => {
    expect(normalizeQuery('  Main   ST ')).toBe('main st');
  });
});

const DRIVER = { lat: 41.765, lng: -72.674 }; // Hartford area

describe('nearby-first search', () => {
  it('draws a box about 50 miles out each way', () => {
    const box = areaAround(DRIVER);
    expect(NEARBY_RADIUS_MILES).toBe(50);
    expect((box.north - DRIVER.lat) * 69).toBeCloseTo(50, 5);
    // east-west: same 50 mi, measured along this latitude
    const eastMiles = (box.east - DRIVER.lng) * 69 * Math.cos((DRIVER.lat * Math.PI) / 180);
    expect(eastMiles).toBeCloseTo(50, 5);
    expect(box.west).toBeLessThan(DRIVER.lng);
    expect(box.south).toBeLessThan(DRIVER.lat);
  });

  it('bounds the nearby search to that box', () => {
    const url = new URL(buildSearchUrl('main st', { area: areaAround(DRIVER) }));
    expect(url.searchParams.get('bounded')).toBe('1');
    expect(url.searchParams.get('viewbox').split(',')).toHaveLength(4);
    expect(new URL(buildSearchUrl('main st')).searchParams.has('viewbox')).toBe(false);
  });

  it('uses nearby results, nearest first, with real distances', async () => {
    const time = fakeTime();
    const far = { place_id: 1, display_name: 'Main St, Springfield, Massachusetts', lat: '42.10', lon: '-72.59' };
    const near = { place_id: 2, display_name: 'Main St, Hartford, Connecticut', lat: '41.77', lon: '-72.67' };
    const fetchImpl = vi.fn().mockResolvedValue(okResponse([far, near]));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    const { results, scope } = await search('main st', { near: DRIVER });
    expect(scope).toBe('nearby');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(new URL(fetchImpl.mock.calls[0][0]).searchParams.get('bounded')).toBe('1');
    expect(results.map((r) => r.id)).toEqual(['2', '1']);
    expect(results[0].milesAway).toBeLessThan(1);
    expect(results[1].milesAway).toBeGreaterThan(20);
  });

  it('widens to the whole US only when nothing matches nearby', async () => {
    const time = fakeTime();
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse([]))
      .mockResolvedValueOnce(okResponse(NOMINATIM_ROWS));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    const { results, scope } = await search('grand canyon', { near: DRIVER });
    expect(scope).toBe('wide');
    expect(results).toHaveLength(2);
    const [nearbyUrl, wideUrl] = fetchImpl.mock.calls.map(([u]) => new URL(u));
    expect(nearbyUrl.searchParams.get('bounded')).toBe('1');
    expect(wideUrl.searchParams.has('bounded')).toBe(false);
    // the second request still respects the 1-per-second rule
    expect(time.waits).toEqual([MIN_INTERVAL_MS]);
  });

  it('caches nearby and wide searches separately', async () => {
    const time = fakeTime();
    const fetchImpl = vi.fn().mockResolvedValue(okResponse(NOMINATIM_ROWS));
    const search = createPlaceSearch({ fetchImpl, now: time.now, wait: time.wait });
    await search('cedar st', { near: DRIVER });
    await search('cedar st');
    await search('cedar st', { near: { lat: 41.7651, lng: -72.6741 } }); // same ~7 mi cell
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

