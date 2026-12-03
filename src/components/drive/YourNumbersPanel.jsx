import { useVehicle } from '../../context/VehicleContext';
import { usePreferences } from '../../context/PreferencesContext';
import { DRIVE_STYLES, ceilCents, computeAcceptRules, matchStyle } from '../../lib/driveRules';
import { formatMoney, formatSmallMoney } from '../../lib/offerMath';
import { resolveOfferEfficiency, resolveOfferPrice } from '../../lib/offerInputs';
import { getEfficiencyUnitLabel } from '../../data/mockVehicles';
import { getPriceUnitLabel } from '../../data/mockStations';
import { EfficiencySource, NumberField } from '../../screens/OfferScreen';
import PriceBadge from '../PriceBadge';

// "Your numbers" — today's accept rules, to glance at when a ping comes in.
// Nothing here needs typing while driving (SPEC.md §16): the inputs are set
// once, parked, and the card is read-only.

const STYLE_ORDER = ['ant', 'cherry'];

function priceCaption(price) {
  if (price.source === 'logged') {
    return price.daysAgo === 0 ? 'logged today' : `logged ${price.daysAgo} day${price.daysAgo === 1 ? '' : 's'} ago`;
  }
  if (price.source === 'nearby') return `best nearby · ${price.stationName}`;
  return '';
}

export default function YourNumbersPanel() {
  const {
    vehicles,
    selectedVehicle,
    selectedVehicleId,
    setSelectedVehicleId,
    activeFactorIds,
    realEfficiency,
    realEfficiencySummary,
    fillUps,
  } = useVehicle();
  const { preferences, setPreference } = usePreferences();

  const floors = preferences.offerFloors;
  const wear = preferences.offerWear;
  const isEv = selectedVehicle.fuelKind === 'ev';
  const effUnit = getEfficiencyUnitLabel(selectedVehicle);
  const priceUnit = getPriceUnitLabel(selectedVehicle.fuelKind);
  const fuelWord = isEv ? 'charging' : 'gas';
  const costWords = `${fuelWord}${wear.enabled ? ' & wear' : ''}`;

  const efficiency = resolveOfferEfficiency({ vehicle: selectedVehicle, activeFactorIds, realEfficiency });
  const price = resolveOfferPrice({ fillUps, fuelKind: selectedVehicle.fuelKind });
  const rules = computeAcceptRules({
    fuelEconomy: efficiency.value,
    pricePerUnit: price.value,
    floors,
    wearEnabled: wear.enabled,
    wearCentsPerMile: wear.centsPerMile,
  });

  const style = matchStyle(floors);
  const lead = style === 'own' ? 'mile' : DRIVE_STYLES[style].lead;

  function pickStyle(id) {
    setPreference('offerFloors', { ...DRIVE_STYLES[id].floors });
  }

  function setFloor(key, value) {
    setPreference('offerFloors', { ...floors, [key]: value });
  }

  const mileRule = rules.ok && (
    <RuleStat key="mile" value={formatMoney(ceilCents(rules.perTripMile))} unit="per trip mile" />
  );
  const minuteRule = rules.ok && (
    <RuleStat key="minute" value={formatMoney(ceilCents(rules.perTripMinute))} unit="per trip minute" />
  );

  return (
    <div className="screen">
      <span className="label">Your driving style</span>
      <div className="style-picker" role="radiogroup" aria-label="Driving style">
        {STYLE_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={style === id}
            className={`style-option ${style === id ? 'selected' : ''}`}
            onClick={() => pickStyle(id)}
          >
            <span className="style-name">{DRIVE_STYLES[id].name}</span>
            <span className="style-tagline">{DRIVE_STYLES[id].tagline}</span>
          </button>
        ))}
        <div
          role="radio"
          aria-checked={style === 'own'}
          aria-disabled="true"
          className={`style-option own ${style === 'own' ? 'selected' : ''}`}
        >
          <span className="style-name">Your own</span>
          <span className="style-tagline">Set below — any change lands here.</span>
        </div>
      </div>

      <section className="rules-card" aria-label="Take a ride when">
        <span className="rules-kicker">Take a ride when the ping pays at least</span>
        {rules.ok ? (
          <>
            <div className="rules-stats">{lead === 'minute' ? [minuteRule, mileRule] : [mileRule, minuteRule]}</div>
            {rules.minFare != null && (
              <p className="rules-line">
                and at least <b className="stat-inline">{formatMoney(rules.minFare)}</b> total
              </p>
            )}
            <p className="rules-caption">
              Trip miles and minutes only, not the pickup. Meet both and you clear your{' '}
              {formatMoney(rules.floors.hourly)}/hr and {formatMoney(rules.floors.perMile)}/mi after {costWords}.
            </p>
          </>
        ) : (
          <p className="rules-caption">{missingMessage(rules.missing, effUnit, priceUnit)}</p>
        )}
      </section>

      {rules.ok && (
        <section className="pickup-card" aria-label="Pickups">
          <span className="pickup-title">Pickups are unpaid, so judge them on their own</span>
          {rules.pickup.maxMinutes != null ? (
            <p className="pickup-rule">
              Skip pickups over <b className="stat-inline">{rules.pickup.maxMinutes} min</b>
              <span className="pickup-aside">
                {' '}
                · that long a pickup costs you about{' '}
                {formatSmallMoney(rules.pickup.maxMinutes * rules.pickup.costPerMinute)} in {costWords}
              </span>
            </p>
          ) : (
            <p className="pickup-rule">No pickup limit set. Add one below.</p>
          )}
          <p className="pickup-aside">
            Each pickup mile costs you about <b className="stat-inline">{formatSmallMoney(rules.pickup.costPerMile)}</b> in{' '}
            {costWords}.
          </p>
        </section>
      )}

      {rules.ok && (
        <section aria-label="Cheat sheet">
          <span className="label section-spacing">Cheat sheet by trip miles</span>
          <div className="cheat-sheet">
            {rules.cheatSheet.map((row) => (
              <div key={row.miles} className="cheat-cell">
                <span className="cheat-miles">{row.miles} mi</span>
                <span className="cheat-pay stat-inline">{formatMoney(ceilCents(row.minPay))}+</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <p className="drive-safety" role="note">
        Glance, don&apos;t type: compare the ping to these numbers, and only use GasGuide when you&apos;re parked.
        Connecticut bans hand-held phone use while driving.
      </p>

      <span className="label section-spacing">Based on</span>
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
      <p className="source-line">
        <EfficiencySource efficiency={efficiency} summary={realEfficiencySummary} effUnit={effUnit} isEv={isEv} />
      </p>
      {price.value && (
        <div className="price-line">
          <PriceBadge price={price.value} label={`per ${priceUnit} · ${priceCaption(price)}`} />
        </div>
      )}
      {price.stale && (
        <p className="field-warning">
          That price was logged {price.daysAgo} days ago. Log a fill-up to update your numbers.
        </p>
      )}

      <section className="floors-card section-spacing" aria-label="Fine-tune">
        <span className="label">Fine-tune</span>
        <p className="hint">What you want to keep after {costWords}. Change any number and the style becomes your own.</p>
        <div className="floors-grid">
          <NumberField label="Per hour" prefix="$" value={floors.hourly} onChange={(v) => setFloor('hourly', v)} placeholder="18" />
          <NumberField label="Per mile" prefix="$" value={floors.perMile} onChange={(v) => setFloor('perMile', v)} placeholder="1.00" />
          <NumberField
            label="Minimum fare"
            prefix="$"
            value={floors.minFare ?? ''}
            onChange={(v) => setFloor('minFare', v)}
            placeholder="none"
          />
          <NumberField
            label="Max pickup (min)"
            value={floors.maxPickupMinutes ?? ''}
            onChange={(v) => setFloor('maxPickupMinutes', v)}
            placeholder="none"
            inputMode="numeric"
          />
        </div>
        <button
          type="button"
          className="check-row"
          role="checkbox"
          aria-checked={wear.enabled}
          onClick={() => setPreference('offerWear', { ...wear, enabled: !wear.enabled })}
        >
          <span className={`checkbox ${wear.enabled ? 'checked' : ''}`} />
          <span className="check-row-text">
            Count wear &amp; tear
            <span className="check-row-hint">Tires, oil, brakes, depreciation — your own estimate per mile.</span>
          </span>
        </button>
        {wear.enabled && (
          <NumberField
            label="Wear cost (cents per mile)"
            value={wear.centsPerMile}
            onChange={(v) => setPreference('offerWear', { ...wear, centsPerMile: v })}
            placeholder="¢ per mile"
          />
        )}
        <p className="field-hint">
          Ant and Cherry Picker are starting points based on how drivers describe the two styles, not advice.
        </p>
      </section>
    </div>
  );
}

function RuleStat({ value, unit }) {
  return (
    <div className="rules-stat">
      <span className="rules-value">{value}</span>
      <span className="rules-unit">{unit}</span>
    </div>
  );
}

function missingMessage(missing, effUnit, priceUnit) {
  if (missing.includes('fuelEconomy')) return `No ${effUnit} for this vehicle yet. Log 3 full-tank fill-ups on the Vehicle tab.`;
  if (missing.includes('pricePerUnit')) return `No price per ${priceUnit} yet. Log a fill-up to set one.`;
  if (missing.includes('wear')) return 'Wear is on but has no value. Enter cents per mile below.';
  return 'One of your numbers below isn’t a number. Check the fine-tune fields.';
}
