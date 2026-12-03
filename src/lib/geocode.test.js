import { describe, expect, it, vi } from 'vitest';
import {
  MIN_INTERVAL_MS,
  SEARCH_URL,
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
      lat: 41.7,
      lng: -72.68,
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
    await expect(search('ab')).resolves.toEqual([]);
    await expect(search('   ')).resolves.toEqual([]);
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
    await expect(search('cedar st')).resolves.toHaveLength(2);
  });

  it('normalizes queries for the cache key', () => {
    expect(normalizeQuery('  Main   ST ')).toBe('main st');
  });
});
