import { useEffect, useMemo, useState } from 'react';
import { conditionFactors, getEfficiencyUnitLabel } from '../data/mockVehicles';
import { getBestPrice, getNearbyStations, getPriceUnitLabel } from '../data/mockStations';
import { useVehicle } from '../context/VehicleContext';
import { usePreferences } from '../context/PreferencesContext';
import { useGeolocation } from '../hooks/useGeolocation';
import { haversineMiles } from '../utils/geo';
import DestinationPicker from '../components/DestinationPicker';
import { distanceSourceLabel } from '../lib/routing';
import FillUpModal from '../components/FillUpModal';
import PriceBadge from '../components/PriceBadge';

// How close the user's location needs to be to a known station before
// GasGuide treats it as "at the pump" and offers the fill-up prompt.
const AT_PUMP_THRESHOLD_MILES = 0.15;

export default function TripCostScreen() {
  const {
    vehicles,
    selectedVehicle,
    selectedVehicleId,
    setSelectedVehicleId,
    activeFactorIds,
    toggleFactor,
    realEfficiency,
    effectiveEfficiency,
    fillUps,
    recordFillUp,
  } = useVehicle();
  const { preferences } = usePreferences();
  const { location: userLocation, status: locationStatus } = useGeolocation();

  const bestPrice = getBestPrice(selectedVehicle.fuelKind);
  const priceUnitLabel = getPriceUnitLabel(selectedVehicle.fuelKind);
  const efficiencyUnitLabel = getEfficiencyUnitLabel(selectedVehicle);

  // { miles, source } — source says how the miles were measured (road /
  // straight-line / typed) so the total never shows an unlabelled distance.
  const [distance, setDistance] = useState({ miles: 0, source: 'none' });
  const distanceMiles = distance.miles;
  const [showFillUp, setShowFillUp] = useState(false);
  // Stations already prompted for this session, so closing the modal
  // doesn't just reopen it on the next render while still parked there.
  const [promptedStationIds, setPromptedStationIds] = useState([]);

  const nearbyStation = useMemo(() => {
    if (!preferences.askAtPump || !userLocation) return null;
    return (
      getNearbyStations(selectedVehicle.fuelKind).find(
        (station) =>
          haversineMiles(userLocation.lat, userLocation.lng, station.lat, station.lng) <=
          AT_PUMP_THRESHOLD_MILES
      ) ?? null
    );
  }, [preferences.askAtPump, userLocation, selectedVehicle.fuelKind]);

  useEffect(() => {
    if (nearbyStation && !promptedStationIds.includes(nearbyStation.id)) {
      setShowFillUp(true);
      setPromptedStationIds((ids) => [...ids, nearbyStation.id]);
    }
  }, [nearbyStation, promptedStationIds]);

  const unitsNeeded = effectiveEfficiency ? distanceMiles / effectiveEfficiency : 0;
  const estimatedCost = bestPrice ? unitsNeeded * bestPrice.price : 0;

  return (
    <div className="screen">
      <div className="hero-cost-card">
        <span className="label">This trip will cost about</span>
        <div className="hero-cost-row">
          <span className="hero-cost">${estimatedCost.toFixed(2)}</span>
          <span className="hero-cost-gallons">{unitsNeeded.toFixed(1)} {priceUnitLabel}</span>
        </div>
        <span className="hero-cost-caption">
          {distanceMiles.toFixed(1)} mi
          {distance.source !== 'none' ? ` ${distanceSourceLabel(distance.source)}` : ''}
          {realEfficiency ? ` · using your real ${efficiencyUnitLabel}` : ''}
        </span>
        {bestPrice && (
          <div className="price-row">
            <PriceBadge price={bestPrice.price} label={`per ${priceUnitLabel} at ${bestPrice.name}`} />
          </div>
        )}
      </div>

      {/* The main thing GasGuide asks of drivers, so it sits right under the
          total, not at the bottom. The line under it says what it does today; once the shared price network exists,
          lead with "Help keep prices accurate nearby" (CLAUDE.md). */}
      <button className="fillup-cta" onClick={() => setShowFillUp(true)}>
        <span className="fillup-cta-title">⛽ Log a fill-up</span>
        <span className="fillup-cta-sub">Updates your gas price and measures your real MPG.</span>
      </button>

      <div className="divider" />

      <span className="label">1. Vehicle</span>
      <div className="chip-row">
        {vehicles.map((vehicle) => (
          <button
            key={vehicle.id}
            className={`chip ${vehicle.id === selectedVehicleId ? 'selected' : ''}`}
            onClick={() => setSelectedVehicleId(vehicle.id)}
          >
            {vehicle.year} {vehicle.make} {vehicle.model}
          </button>
        ))}
      </div>

      <span className="label section-spacing">2. Where are you headed?</span>
      <p className="hint">Search an address, then drag the pin to the exact spot.</p>
      <DestinationPicker
        onDistanceChange={setDistance}
        userLocation={userLocation}
        locationStatus={locationStatus}
      />

      <span className="label section-spacing">3. Anything affecting mileage?</span>
      <p className="hint">Optional — you know your car best.</p>
      <div className="factor-wrap">
        {conditionFactors.map((factor) => (
          <button
            key={factor.id}
            className={`factor-chip ${activeFactorIds.includes(factor.id) ? 'active' : ''}`}
            onClick={() => toggleFactor(factor.id)}
          >
            {factor.label}
          </button>
        ))}
      </div>

      {showFillUp && (
        <FillUpModal
          vehicle={selectedVehicle}
          existingFillUps={fillUps}
          onSave={recordFillUp}
          onClose={() => setShowFillUp(false)}
        />
      )}
    </div>
  );
}
