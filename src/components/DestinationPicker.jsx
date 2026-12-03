import { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { haversineMiles } from '../utils/geo';
import { searchPlaces as defaultSearchPlaces, MIN_QUERY_LENGTH, NEARBY_RADIUS_MILES } from '../lib/geocode';
import { getRoadDistance as defaultGetRoadDistance, ROUTER_CREDIT } from '../lib/routing';

// Same fallback center StationMapScreen.jsx uses, so the map never renders
// blank before a pin or the user's location is available.
const DEFAULT_CENTER = [41.7, -72.68];

function destPinIcon() {
  return L.divIcon({
    className: '',
    html: '<div class="dest-pin"></div>',
    iconSize: [26, 26],
    iconAnchor: [13, 26],
  });
}

function RecenterMap({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (lat != null && lng != null) {
      map.setView([lat, lng], 14);
    }
  }, [lat, lng, map]);
  return null;
}

/**
 * Destination search + pin → trip distance.
 *
 * Reports distance as onDistanceChange({ miles, source }) where source is
 * 'road' (driving route), 'straight' (route unavailable — labelled as such,
 * never passed off as driving miles) or 'typed' (location off, user entered
 * miles). searchPlaces / getRoadDistance are injectable for tests.
 */
export default function DestinationPicker({
  onDistanceChange,
  userLocation,
  locationStatus,
  searchPlaces = defaultSearchPlaces,
  getRoadDistance = defaultGetRoadDistance,
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState({ status: 'idle', results: [], scope: 'none' });
  const [pin, setPin] = useState(null);
  const [route, setRoute] = useState({ status: 'idle' });
  const [manualMiles, setManualMiles] = useState('');
  const searchAbortRef = useRef(null);
  const resultsRef = useRef(null);
  const mapRef = useRef(null);

  // Put the phone keyboard away so the map and results are visible.
  function dismissKeyboard() {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  // Search runs on submit only (Enter / Search button) — Nominatim's usage
  // policy forbids search-as-you-type. Nearby (~50 mi) first, wider only if
  // nothing matches nearby (see lib/geocode.js).
  async function handleSearch(event) {
    event.preventDefault();
    dismissKeyboard();
    if (query.trim().length < MIN_QUERY_LENGTH) {
      setSearch({ status: 'too-short', results: [], scope: 'none' });
      return;
    }
    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearch({ status: 'searching', results: [], scope: 'none' });
    try {
      const { results, scope } = await searchPlaces(query, {
        signal: controller.signal,
        near: userLocation ?? null,
      });
      setSearch({ status: results.length ? 'done' : 'none', results, scope });
    } catch (err) {
      if (err.name !== 'AbortError') setSearch({ status: 'error', results: [], scope: 'none' });
    }
  }

  useEffect(() => () => searchAbortRef.current?.abort(), []);

  // The search box sits low on a phone screen, so bring what changed into
  // view: the results when they arrive, then the map once a place is picked.
  // 'nearest' scrolls only as far as needed and never under the pinned total.
  useEffect(() => {
    if (search.status === 'done') resultsRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [search.status]);
  useEffect(() => {
    if (pin) mapRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [pin]);

  function closeResults() {
    setSearch({ status: 'idle', results: [], scope: 'none' });
  }

  function selectResult(result) {
    dismissKeyboard();
    setPin({ lat: result.lat, lng: result.lng });
    setQuery(result.shortLabel);
    closeResults();
  }

  function handleDragEnd(e) {
    const { lat, lng } = e.target.getLatLng();
    setPin({ lat, lng });
  }

  // One route request per destination change (pick or drag) — never on a
  // timer. Location is a single fix (useGeolocation), so this can't loop.
  const fromLat = userLocation?.lat;
  const fromLng = userLocation?.lng;
  const toLat = pin?.lat;
  const toLng = pin?.lng;
  useEffect(() => {
    if (fromLat == null || toLat == null) return undefined;
    const from = { lat: fromLat, lng: fromLng };
    const to = { lat: toLat, lng: toLng };
    const controller = new AbortController();
    setRoute({ status: 'routing' });

    getRoadDistance(from, to, { signal: controller.signal })
      .then(({ miles, minutes }) => {
        setRoute({ status: 'road', miles, minutes });
        onDistanceChange({ miles, source: 'road' });
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        const miles = haversineMiles(from.lat, from.lng, to.lat, to.lng);
        setRoute({ status: 'straight', miles });
        onDistanceChange({ miles, source: 'straight' });
      });

    return () => controller.abort();
  }, [fromLat, fromLng, toLat, toLng, getRoadDistance, onDistanceChange]);

  function handleManualMiles(value) {
    setManualMiles(value);
    const miles = parseFloat(value);
    onDistanceChange({ miles: Number.isFinite(miles) && miles > 0 ? miles : 0, source: 'typed' });
  }

  const center = pin
    ? [pin.lat, pin.lng]
    : userLocation
      ? [userLocation.lat, userLocation.lng]
      : DEFAULT_CENTER;
  const showManualFallback = locationStatus === 'denied' || locationStatus === 'unsupported';

  return (
    <div>
      <form className="search-row" role="search" onSubmit={handleSearch}>
        <input
          className="text-input"
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Destination"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search an address or place"
        />
        <button className="search-button" type="submit" disabled={search.status === 'searching'}>
          {search.status === 'searching' ? 'Searching…' : 'Search'}
        </button>
      </form>

      {search.status === 'too-short' && (
        <p className="body-muted">Type at least {MIN_QUERY_LENGTH} characters, then search.</p>
      )}
      {search.status === 'none' && <p className="body-muted">No places found. Try adding the town.</p>}
      {search.status === 'error' && (
        <p className="body-muted">Search isn't reachable right now. Try again in a moment.</p>
      )}
      {search.results.length > 0 && (
        <div className="search-results" role="listbox" aria-label="Search results" ref={resultsRef}>
          <div className="search-results-header">
            <span>
              {search.scope === 'nearby'
                ? `Within about ${NEARBY_RADIUS_MILES} mi of you`
                : userLocation
                  ? `Nothing within ${NEARBY_RADIUS_MILES} mi, so showing farther matches`
                  : 'Matches across the US'}
            </span>
            <button type="button" className="search-results-close" onClick={closeResults} aria-label="Close results">
              ✕
            </button>
          </div>
          {search.results.map((r) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected="false"
              className="search-result-row"
              onClick={() => selectResult(r)}
            >
              <span className="search-result-text">
                <span className="search-result-name">{r.shortLabel}</span>
                {r.detail && <span className="search-result-detail">{r.detail}</span>}
              </span>
              {r.milesAway != null && (
                <span className="search-result-distance stat-inline">~{r.milesAway.toFixed(0)} mi</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="picker-map" ref={mapRef}>
        <MapContainer center={center} zoom={pin ? 14 : 11} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            attribution='&copy; OpenStreetMap contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {pin && (
            <Marker
              position={[pin.lat, pin.lng]}
              icon={destPinIcon()}
              draggable
              eventHandlers={{ dragend: handleDragEnd }}
            />
          )}
          <RecenterMap lat={pin?.lat} lng={pin?.lng} />
        </MapContainer>
      </div>

      {route.status === 'routing' && <p className="body-muted">Getting the driving distance…</p>}
      {route.status === 'road' && (
        <p className="body-muted route-line">
          <span className="stat-inline">{route.miles.toFixed(1)} mi</span> by road
          {route.minutes != null && <> · about <span className="stat-inline">{Math.round(route.minutes)} min</span> without traffic</>}
          <span className="route-credit">{ROUTER_CREDIT}</span>
        </p>
      )}
      {route.status === 'straight' && (
        <p className="body-muted route-line">
          Couldn't get a driving route right now, so this uses{' '}
          <span className="stat-inline">{route.miles.toFixed(1)} mi</span> straight-line. Driving is usually longer.
        </p>
      )}

      {locationStatus === 'loading' && <p className="body-muted">Finding your location…</p>}
      {locationStatus === 'ready' && !pin && (
        <p className="body-muted">Search for a destination above to calculate distance.</p>
      )}

      {showManualFallback && (
        <>
          <p className="body-muted">
            Turn on location access to auto-calculate distance, or just enter miles:
          </p>
          <input
            className="text-input"
            aria-label="Trip miles"
            value={manualMiles}
            onChange={(e) => handleManualMiles(e.target.value)}
            inputMode="decimal"
            placeholder="e.g. 42 miles"
          />
        </>
      )}
    </div>
  );
}
