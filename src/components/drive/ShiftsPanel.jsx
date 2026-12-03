import { useState } from 'react';
import { useVehicle } from '../../context/VehicleContext';
import { usePreferences } from '../../context/PreferencesContext';
import { computeShift, summarizeShifts, validateShift } from '../../lib/shifts';
import { todayISO } from '../../lib/fillUps';
import { formatMoney } from '../../lib/offerMath';
import { resolveOfferEfficiency, resolveOfferPrice } from '../../lib/offerInputs';
import { getEfficiencyUnitLabel } from '../../data/mockVehicles';
import { getPriceUnitLabel } from '../../data/mockStations';
import { NumberField } from '../../screens/OfferScreen';
import { useShifts } from '../../hooks/useShifts';

// The Truth Report: log a shift once you're parked, see what you really kept.
// Unpaid driving gets its own line instead of disappearing into an average.

const EMPTY_FORM = { earnings: '', hours: '', totalMiles: '', paidMiles: '' };

/** "2026-12-02" → "Wed, Dec 2" (local date, no time-zone shift). */
export function formatShiftDate(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatHours(hours) {
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  if (minutes === 60) return `${whole + 1}h`;
  return minutes ? `${whole}h ${minutes}m` : `${whole}h`;
}

function sourceWords(efficiency, effUnit, price, priceUnit) {
  const eff =
    efficiency.source === 'real'
      ? `your real ${efficiency.value.toFixed(1)} ${effUnit}`
      : efficiency.source
        ? `EPA ${efficiency.source === 'epa-city' ? 'city ' : ''}${efficiency.base} ${effUnit}${
            efficiency.penaltyPct ? ` −${efficiency.penaltyPct}%` : ''
          }`
        : null;
  const pr =
    price.source === 'logged'
      ? `$${price.value.toFixed(2)}/${priceUnit} logged`
      : price.source === 'nearby'
        ? `$${price.value.toFixed(2)}/${priceUnit} at ${price.stationName}`
        : null;
  return eff && pr ? `${eff} · ${pr}` : null;
}

export default function ShiftsPanel() {
  const { selectedVehicle, activeFactorIds, realEfficiency, fillUps } = useVehicle();
  const { preferences } = usePreferences();
  const { shifts, addShift, removeShift } = useShifts();
  const [form, setForm] = useState(EMPTY_FORM);
  const [date, setDate] = useState(todayISO());
  const [errors, setErrors] = useState({});
  const [confirmingId, setConfirmingId] = useState(null);

  const wear = preferences.offerWear;
  const isEv = selectedVehicle.fuelKind === 'ev';
  const fuelWord = isEv ? 'charging' : 'gas';
  const costWords = `${fuelWord}${wear.enabled ? ' & wear' : ''}`;
  const effUnit = getEfficiencyUnitLabel(selectedVehicle);
  const priceUnit = getPriceUnitLabel(selectedVehicle.fuelKind);
  const efficiency = resolveOfferEfficiency({ vehicle: selectedVehicle, activeFactorIds, realEfficiency });
  const price = resolveOfferPrice({ fillUps, fuelKind: selectedVehicle.fuelKind });
  const basedOn = sourceWords(efficiency, effUnit, price, priceUnit);
  const today = todayISO();

  function setField(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function save(event) {
    event.preventDefault();
    const check = validateShift({ ...form, date, today });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    const result = computeShift({
      ...check.values,
      fuelEconomy: efficiency.value,
      pricePerUnit: price.value,
      wearEnabled: wear.enabled,
      wearCentsPerMile: wear.centsPerMile,
    });
    if (!result) {
      setErrors({ form: `GasGuide needs a ${effUnit} and a ${priceUnit} price for this vehicle first. Log a fill-up on the Vehicle tab.` });
      return;
    }
    addShift({
      id: `shift-${Date.now()}`,
      savedAt: Date.now(),
      date,
      vehicleName: `${selectedVehicle.year} ${selectedVehicle.make} ${selectedVehicle.model}`,
      basedOn,
      costWords,
      result,
    });
    setForm(EMPTY_FORM);
    setErrors({});
  }

  const latest = shifts[0];
  const week = summarizeShifts(shifts, { today });

  return (
    <div className="screen">
      {latest ? (
        <TruthCard shift={latest} />
      ) : (
        <section className="truth-card empty" aria-label="Truth report">
          <span className="truth-kicker">The Truth Report</span>
          <p className="truth-empty">
            Log a shift below to see what you really kept per hour after {costWords}, and how many miles nobody paid you for.
          </p>
        </section>
      )}

      {week && week.count > 1 && (
        <section className="week-card" aria-label="Last 7 days">
          <span className="label">Last 7 days · {week.count} shifts</span>
          <p className="week-line">
            Kept <b className="stat-inline">{formatMoney(week.netPerHour)}/hr</b> of the {formatMoney(week.grossPerHour)}/hr
            the apps paid · {formatHours(week.hours)} online
          </p>
          {week.unpaid && (
            <p className="week-line">
              Unpaid driving: <b className="stat-inline">{Math.round(week.unpaid.miles)} mi</b> (
              {Math.round(week.unpaid.share * 100)}%) · {formatMoney(week.unpaid.cost)}
            </p>
          )}
        </section>
      )}

      <form className="shift-form section-spacing" onSubmit={save} aria-label="Log a shift">
        <span className="label">Log a shift</span>
        <p className="hint">Once you&apos;re parked. Totals from your driver app and your odometer are all it needs.</p>
        <label className="field">
          <span className="field-label">Date</span>
          <input
            className="text-input"
            type="date"
            value={date}
            max={today}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Shift date"
          />
          {errors.date && <span className="field-error">{errors.date}</span>}
        </label>
        <div className="floors-grid">
          <div>
            <NumberField label="Earnings" prefix="$" value={form.earnings} onChange={(v) => setField('earnings', v)} placeholder="0.00" />
            {errors.earnings && <span className="field-error">{errors.earnings}</span>}
          </div>
          <div>
            <NumberField
              label="Hours online"
              value={form.hours}
              onChange={(v) => setField('hours', v)}
              placeholder="6:30"
              inputMode="text"
            />
            {errors.hours && <span className="field-error">{errors.hours}</span>}
          </div>
          <div>
            <NumberField label="Miles driven" value={form.totalMiles} onChange={(v) => setField('totalMiles', v)} placeholder="0" />
            {errors.totalMiles && <span className="field-error">{errors.totalMiles}</span>}
          </div>
          <div>
            <NumberField label="Paid trip miles" value={form.paidMiles} onChange={(v) => setField('paidMiles', v)} placeholder="optional" />
            {errors.paidMiles && <span className="field-error">{errors.paidMiles}</span>}
          </div>
        </div>
        <p className="field-hint">
          Earnings: tips included. Miles driven: everything since you went online. Paid trip miles: from the app&apos;s
          earnings summary; leave blank if you don&apos;t have it.
        </p>
        {errors.form && <p className="field-error">{errors.form}</p>}
        {basedOn && <p className="source-line">Costs from {basedOn}.</p>}
        <button className="modal-save-button" type="submit">
          See what I kept
        </button>
      </form>

      {shifts.length > 0 && (
        <section className="section-spacing" aria-label="Past shifts">
          <span className="label">Past shifts</span>
          <ul className="shift-list">
            {shifts.map((s) => (
              <li key={s.id} className="shift-row">
                <div className="shift-row-main">
                  <span className="shift-row-date">{formatShiftDate(s.date)}</span>
                  <span className="shift-row-figures">
                    <b className="stat-inline">{formatMoney(s.result.netPerHour)}/hr</b> kept ·{' '}
                    {formatMoney(s.result.earnings)} in {formatHours(s.result.hours)}
                    {s.result.unpaid && <> · {Math.round(s.result.unpaid.share * 100)}% unpaid miles</>}
                  </span>
                </div>
                {confirmingId === s.id ? (
                  <span className="shift-row-actions">
                    <button className="link-button danger" onClick={() => removeShift(s.id)}>
                      Remove
                    </button>
                    <button className="link-button" onClick={() => setConfirmingId(null)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button className="link-button" onClick={() => setConfirmingId(s.id)} aria-label={`Remove shift on ${formatShiftDate(s.date)}`}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="field-hint">Shifts stay on this phone. GasGuide never connects to your Uber or Lyft account.</p>
    </div>
  );
}

function capitalize(words = 'gas') {
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function TruthCard({ shift }) {
  const r = shift.result;
  const lost = r.net < 0;
  return (
    <section className={`truth-card ${lost ? 'loss' : ''}`} aria-label="Truth report">
      <span className="truth-kicker">The Truth Report · {formatShiftDate(shift.date)}</span>
      <div className="truth-hero">
        <span className="truth-value">{formatMoney(r.netPerHour)}</span>
        <span className="truth-unit">/hr you kept · {formatHours(r.hours)} online</span>
      </div>
      <p className="truth-line">
        The apps paid {formatMoney(r.grossPerHour)}/hr. {capitalize(shift.costWords)} took{' '}
        {formatMoney(r.fuelCost + r.wearCost)}, leaving {formatMoney(r.net)} from {formatMoney(r.earnings)}.
      </p>
      {r.unpaid ? (
        <div className="truth-unpaid">
          <span className="truth-unpaid-title">Unpaid driving</span>
          <span>
            <b className="stat-inline">{Math.round(r.unpaid.miles)} of {Math.round(r.totalMiles)} mi</b> (
            {Math.round(r.unpaid.share * 100)}%) were pickups and empty miles, costing you {formatMoney(r.unpaid.cost)} that no
            one paid for.
          </span>
        </div>
      ) : (
        <p className="truth-line muted">Add paid trip miles next time to see your unpaid driving.</p>
      )}
      {shift.basedOn && <p className="truth-source">Costs from {shift.basedOn}.</p>}
    </section>
  );
}
