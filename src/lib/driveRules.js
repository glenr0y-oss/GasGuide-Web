// "Your numbers" — accept rules a driver can check against a ping at a
// glance, with nothing to type while driving (SPEC.md §16).
//
// The ride apps give drivers ~10–15 seconds to accept, and typing into a
// phone while driving is illegal in Connecticut (and most states). So the
// math happens before the shift: real cost per mile + the driver's floors
// become two numbers to compare with what the ping shows — pay per trip mile
// and pay per trip minute — plus a separate pickup rule, because pickups are
// unpaid and drivers judge them on their own.
//
// Pure: no React, no storage. Same inputs and floors as the "Worth it?"
// verdict (offerMath.js), so the rules and the calculator can't disagree.

import { RETURN_MINUTES_PER_MILE, parseAmount } from './offerMath';

/** Miles covered per minute at the same 30 mph the verdict assumes for the drive back. */
export const MILES_PER_MINUTE = 1 / RETURN_MINUTES_PER_MILE;

/** Trip lengths for the at-a-glance cheat sheet. */
export const CHEAT_SHEET_MILES = [3, 5, 8, 12, 20];

/**
 * Driving styles, after The Rideshare Guy's "Ant" (volume) and "Cherry
 * Picker" (quality). A style is only a preset of floors: picking one writes
 * these values, and the app shows whichever style the current floors match
 * (or "Your own" when they match neither). Starting points, not advice —
 * every number stays editable.
 */
export const DRIVE_STYLES = {
  ant: {
    id: 'ant',
    name: 'Ant',
    tagline: 'Volume — take most rides, keep moving.',
    lead: 'minute',
    floors: { hourly: '20', perMile: '0.60', minFare: '', maxPickupMinutes: '12' },
  },
  cherry: {
    id: 'cherry',
    name: 'Cherry Picker',
    tagline: 'Quality — fewer rides that pay well.',
    lead: 'mile',
    floors: { hourly: '18', perMile: '1.10', minFare: '5', maxPickupMinutes: '8' },
  },
};

const FLOOR_KEYS = ['hourly', 'perMile', 'minFare', 'maxPickupMinutes'];

function sameNumber(a, b) {
  const blankA = a == null || String(a).trim() === '';
  const blankB = b == null || String(b).trim() === '';
  if (blankA || blankB) return blankA && blankB;
  const x = parseAmount(a);
  const y = parseAmount(b);
  return x != null && y != null && Math.abs(x - y) < 1e-9;
}

/** 'ant' | 'cherry' when the floors match that preset exactly (by value), else 'own'. */
export function matchStyle(floors = {}) {
  for (const style of Object.values(DRIVE_STYLES)) {
    if (FLOOR_KEYS.every((key) => sameNumber(floors[key], style.floors[key]))) return style.id;
  }
  return 'own';
}

/**
 * What one mile costs to drive, split so the screen can show each part.
 * @returns {{fuel: number, wear: number, total: number}|null}
 */
export function costPerMile({ fuelEconomy, pricePerUnit, wearEnabled = false, wearCentsPerMile = '' }) {
  if (!(fuelEconomy > 0) || !(pricePerUnit > 0)) return null;
  const wearCents = wearEnabled ? parseAmount(wearCentsPerMile) : 0;
  if (wearEnabled && (wearCents == null || wearCents < 0)) return null;
  const fuel = pricePerUnit / fuelEconomy;
  const wear = wearEnabled ? wearCents / 100 : 0;
  return { fuel, wear, total: fuel + wear };
}

function optionalAmount(raw) {
  if (raw == null || String(raw).trim() === '') return { value: null, ok: true };
  const value = parseAmount(raw);
  return { value, ok: value != null && value >= 0 };
}

/**
 * The accept rules for today. All amounts are what the ping should show
 * (gross pay), worked back from the driver's floors, which are after costs:
 *
 *   perTripMile   = costPerMile + perMileFloor
 *   perTripMinute = hourlyFloor ÷ 60 + costPerMile × MILES_PER_MINUTE
 *                   (gas for the minutes driven, at 30 mph)
 *   pickup        = unpaid: costs costPerMile per mile, judged by its own
 *                   time limit, kept out of the trip numbers on purpose
 *
 * Exact values are returned; the screen rounds thresholds UP to the cent so
 * a driver who meets the displayed number always meets the real one.
 */
export function computeAcceptRules({ fuelEconomy, pricePerUnit, floors = {}, wearEnabled = false, wearCentsPerMile = '' }) {
  const missing = [];
  const cost = costPerMile({ fuelEconomy, pricePerUnit, wearEnabled, wearCentsPerMile });
  if (!(fuelEconomy > 0)) missing.push('fuelEconomy');
  if (!(pricePerUnit > 0)) missing.push('pricePerUnit');
  if (fuelEconomy > 0 && pricePerUnit > 0 && !cost) missing.push('wear');

  const hourly = parseAmount(floors.hourly);
  const perMile = parseAmount(floors.perMile);
  const minFare = optionalAmount(floors.minFare);
  const maxPickup = optionalAmount(floors.maxPickupMinutes);
  if (hourly == null || hourly < 0 || perMile == null || perMile < 0 || !minFare.ok || !maxPickup.ok) {
    missing.push('floors');
  }
  if (missing.length) return { ok: false, missing };

  const perTripMile = cost.total + perMile;
  const perTripMinute = hourly / 60 + cost.total * MILES_PER_MINUTE;
  const minFareValue = minFare.value > 0 ? minFare.value : null;

  return {
    ok: true,
    missing: [],
    cost,
    floors: { hourly, perMile, minFare: minFareValue, maxPickupMinutes: maxPickup.value },
    perTripMile,
    perTripMinute,
    minFare: minFareValue,
    pickup: {
      maxMinutes: maxPickup.value,
      costPerMile: cost.total,
      costPerMinute: cost.total * MILES_PER_MINUTE,
    },
    cheatSheet: CHEAT_SHEET_MILES.map((miles) => ({
      miles,
      minPay: Math.max(perTripMile * miles, minFareValue ?? 0),
    })),
  };
}

/** Rounds a threshold UP to the cent, so meeting the shown number means meeting the rule. */
export function ceilCents(n) {
  return Math.ceil(n * 100 - 1e-9) / 100;
}
