// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

// Leaflet needs real layout; these tests are about search and distance, so
// stand in for the map with plain elements.
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div data-testid="map">{children}</div>,
  TileLayer: () => null,
  Marker: () => <div data-testid="pin" />,
  useMap: () => ({ setView: () => {} }),
}));

import DestinationPicker from './DestinationPicker';

const HOME = { lat: 41.765, lng: -72.674 };
const PLACE = {
  id: '11',
  label: '142 Cedar St, Newington, Connecticut',
  shortLabel: '142 Cedar St, Newington',
  detail: 'Connecticut',
  lat: 41.7,
  lng: -72.68,
  milesAway: 4.5,
};

let searchPlaces;
let getRoadDistance;
let onDistanceChange;

beforeEach(() => {
  searchPlaces = vi.fn().mockResolvedValue({ results: [PLACE], scope: 'nearby' });
  getRoadDistance = vi.fn().mockResolvedValue({ miles: 6.24, minutes: 13.4 });
  onDistanceChange = vi.fn();
});
afterEach(cleanup);

function renderPicker(props = {}) {
  return render(
    <DestinationPicker
      onDistanceChange={onDistanceChange}
      userLocation={HOME}
      locationStatus="ready"
      searchPlaces={searchPlaces}
      getRoadDistance={getRoadDistance}
      {...props}
    />
  );
}

const typeQuery = (text) => fireEvent.change(screen.getByLabelText('Destination'), { target: { value: text } });
const submit = () => fireEvent.submit(screen.getByRole('search'));

describe('DestinationPicker search', () => {
  it('never searches while typing (no autocomplete)', async () => {
    renderPicker();
    typeQuery('142 Ced');
    typeQuery('142 Cedar');
    typeQuery('142 Cedar St');
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it('searches once when the user submits', async () => {
    renderPicker();
    typeQuery('142 Cedar St');
    submit();
    expect(await screen.findByText(PLACE.shortLabel)).toBeTruthy();
    expect(searchPlaces).toHaveBeenCalledTimes(1);
    expect(searchPlaces.mock.calls[0][0]).toBe('142 Cedar St');
    // searches around the driver, and says so
    expect(searchPlaces.mock.calls[0][1].near).toEqual(HOME);
    expect(screen.getByText('Within about 50 mi of you')).toBeTruthy();
    expect(screen.getByText('~5 mi')).toBeTruthy();
  });

  it('asks for more text instead of sending a too-short search', () => {
    renderPicker();
    typeQuery('ab');
    submit();
    expect(screen.getByText(/at least 3 characters/)).toBeTruthy();
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it('says so when nothing is found or the service is down', async () => {
    searchPlaces.mockResolvedValueOnce({ results: [], scope: 'wide' }).mockRejectedValueOnce(new Error('HTTP 503'));
    renderPicker();
    typeQuery('nowhere at all');
    submit();
    expect(await screen.findByText(/No places found/)).toBeTruthy();
    submit();
    expect(await screen.findByText(/isn't reachable right now/)).toBeTruthy();
  });
});

describe('DestinationPicker keeps the map clear', () => {
  it('puts the keyboard away when you search', async () => {
    renderPicker();
    const box = screen.getByLabelText('Destination');
    box.focus();
    expect(document.activeElement).toBe(box);
    typeQuery('142 Cedar St');
    submit();
    expect(document.activeElement).not.toBe(box);
    await screen.findByText(PLACE.shortLabel);
  });

  it('closes the results once a place is picked', async () => {
    renderPicker();
    typeQuery('142 Cedar St');
    submit();
    fireEvent.click(await screen.findByText(PLACE.shortLabel));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByLabelText('Destination').value).toBe('142 Cedar St, Newington');
  });

  it('can close the results without picking', async () => {
    renderPicker();
    typeQuery('142 Cedar St');
    submit();
    await screen.findByRole('listbox');
    fireEvent.click(screen.getByLabelText('Close results'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('turns off the browser\'s own suggestion popup', () => {
    renderPicker();
    const box = screen.getByLabelText('Destination');
    expect(box.getAttribute('autocomplete')).toBe('off');
    expect(box.getAttribute('type')).toBe('text');
  });

  it('says when it had to look farther than 50 mi', async () => {
    searchPlaces.mockResolvedValueOnce({ results: [{ ...PLACE, milesAway: 2100 }], scope: 'wide' });
    renderPicker();
    typeQuery('grand canyon');
    submit();
    expect(await screen.findByText('Nothing within 50 mi, so showing farther matches')).toBeTruthy();
  });

  it('searches the whole US when location is unknown', async () => {
    searchPlaces.mockResolvedValueOnce({ results: [{ ...PLACE, milesAway: null }], scope: 'wide' });
    renderPicker({ userLocation: null, locationStatus: 'denied' });
    typeQuery('142 Cedar St');
    submit();
    expect(await screen.findByText('Matches across the US')).toBeTruthy();
    expect(searchPlaces.mock.calls[0][1].near).toBeNull();
  });
});

describe('DestinationPicker distance', () => {
  async function pickPlace() {
    typeQuery('142 Cedar St');
    submit();
    fireEvent.click(await screen.findByText(PLACE.shortLabel));
  }

  it('uses the driving route and labels it "by road"', async () => {
    renderPicker();
    await pickPlace();
    await waitFor(() => expect(onDistanceChange).toHaveBeenCalledWith({ miles: 6.24, source: 'road' }));
    expect(getRoadDistance).toHaveBeenCalledWith(HOME, { lat: PLACE.lat, lng: PLACE.lng }, expect.anything());
    expect(screen.getByText('6.2 mi')).toBeTruthy();
    expect(screen.getByText(/by road/)).toBeTruthy();
    expect(screen.getByText('13 min')).toBeTruthy();
    expect(screen.getByText(/Driving route by OSRM/)).toBeTruthy();
  });

  it('falls back to straight-line only when routing fails, and says so', async () => {
    getRoadDistance.mockRejectedValue(new Error('HTTP 503'));
    renderPicker();
    await pickPlace();
    await waitFor(() => expect(onDistanceChange).toHaveBeenCalled());
    const [{ miles, source }] = onDistanceChange.mock.calls.at(-1);
    expect(source).toBe('straight');
    expect(miles).toBeGreaterThan(4); // Hartford-area points ~4.5 mi apart as the crow flies
    expect(miles).toBeLessThan(5);
    expect(screen.getByText(/Couldn't get a driving route/)).toBeTruthy();
    expect(screen.getByText(/straight-line/)).toBeTruthy();
  });

  it('does not request a route until both ends are known', async () => {
    renderPicker({ userLocation: null, locationStatus: 'loading' });
    await pickPlace();
    expect(getRoadDistance).not.toHaveBeenCalled();
  });

  it('reports typed miles as typed when location is off', () => {
    renderPicker({ userLocation: null, locationStatus: 'denied' });
    fireEvent.change(screen.getByLabelText('Trip miles'), { target: { value: '42' } });
    expect(onDistanceChange).toHaveBeenLastCalledWith({ miles: 42, source: 'typed' });
    fireEvent.change(screen.getByLabelText('Trip miles'), { target: { value: 'abc' } });
    expect(onDistanceChange).toHaveBeenLastCalledWith({ miles: 0, source: 'typed' });
  });
});
