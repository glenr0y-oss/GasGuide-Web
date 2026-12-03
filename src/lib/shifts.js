// The "Truth Report" — what a shift really paid once gas (and wear) come
// out, logged after the shift while parked (SPEC.md §16).
//
// Unpaid driving (pickups, driving to demand, the drive home) is shown as
// its own line rather than buried in an average: the apps only pay for trip
// miles, and seeing that gap is the point.
//
// Pure: no React, no storage. Each saved shift keeps a snapshot of the fuel
// economy and price it used (with their sources), so history doesn't change
// when gas prices do.

import { parseAmount } from './offerMath';
import { costPerMile } from './driveRules';

export const SHIFT_LIMITS = { hours: 24, earnings: 2000, miles: 1000 };

/**
 * Hours online as typed: "6.5", "6:30", "6h 30m", "6h", "45m".
 * @returns {number|null}
 */
export function parseHours(value) {
  if (value == null) return null;
  const text = String(value).trim().toLowerCase();
  if (!text) return null;
  const clock = text.match(/^(\d{1,2}):([0-5]\d)$/);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  const hm = text.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:rs?|ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/);
  if (hm && (hm[1] || hm[2])) return Number(hm[1] || 0) + Number(hm[2] || 0) / 60;
  return parseAmount(text);
}

/**
 * Checks a shift as typed. Returns { ok, errors, values } — errors are keyed
 * by field with a plain-English message; values are parsed numbers.
 */
export function validateShift({ earnings, hours, totalMiles, paidMiles, date, today }) {
  const errors = {};
  const e = parseAmount(earnings);
  const h = parseHours(hours);
  const m = parseAmount(totalMiles);
  const paidBlank = paidMiles == null || String(paidMiles).trim() === '';
  const p = paidBlank ? null : parseAmount(paidMiles);

  if (e == null || e < 0) errors.earnings = 'Enter what the apps paid you, tips included.';
  else if (e > SHIFT_LIMITS.earnings) errors.earnings = `That's over $${SHIFT_LIMITS.earnings} for one shift. Typo?`;

  if (h == null || !(h > 0)) errors.hours = 'Enter hours online, like 6.5 or 6:30.';
  else if (h > SHIFT_LIMITS.hours) errors.hours = 'A shift can’t be longer than 24 hours.';

  if (m == null || !(m > 0)) errors.totalMiles = 'Enter the miles you drove this shift.';
  else if (m > SHIFT_LIMITS.miles) errors.totalMiles = `That's over ${SHIFT_LIMITS.miles} miles. Typo?`;

  if (!paidBlank) {
    if (p == null || p < 0) errors.paidMiles = 'Enter the paid trip miles, or leave it blank.';
    else if (m != null && m > 0 && p > m) errors.paidMiles = 'Paid miles can’t be more than the miles you drove.';
  }

  if (date && today && date > today) errors.date = 'That date is in the future.';

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    values: { earnings: e, hours: h, totalMiles: m, paidMiles: p },
  };
}

/**
 * The money for one shift. Unrounded; round for display only.
 * paidMiles is optional — without it there's no unpaid-driving line.
 */
export function computeShift({ earnings, hours, totalMiles, paidMiles = null, fuelEconomy, pricePerUnit, wearEnabled = false, wearCentsPerMile = '' }) {
  const cost = costPerMile({ fuelEconomy, pricePerUnit, wearEnabled, wearCentsPerMile });
  if (!cost || !(hours > 0) || !(totalMiles > 0) || !(earnings >= 0)) return null;

  const fuelCost = totalMiles * cost.fuel;
  const wearCost = totalMiles * cost.wear;
  const net = earnings - fuelCost - wearCost;
  const hasPaid = paidMiles != null && paidMiles >= 0 && paidMiles <= totalMiles;
  const unpaidMiles = hasPaid ? totalMiles - paidMiles : null;

  return {
    earnings,
    hours,
    totalMiles,
    fuelCost,
    wearCost,
    net,
    grossPerHour: earnings / hours,
    netPerHour: net / hours,
    netPerMile: net / totalMiles,
    paidMiles: hasPaid ? paidMiles : null,
    unpaid: hasPaid
      ? {
          miles: unpaidMiles,
          share: unpaidMiles / totalMiles,
          cost: unpaidMiles * cost.total,
        }
      : null,
  };
}

/** Totals for the shifts dated within the last `days` days (today included). */
export function summarizeShifts(shifts, { today, days = 7 } = {}) {
  const end = new Date(`${today}T00:00:00`);
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const inWindow = shifts.filter((s) => {
    const d = new Date(`${s.date}T00:00:00`);
    return d >= start && d <= end;
  });
  if (!inWindow.length) return null;

  const sum = (pick) => inWindow.reduce((total, s) => total + (pick(s) ?? 0), 0);
  const hours = sum((s) => s.result.hours);
  const earnings = sum((s) => s.result.earnings);
  const net = sum((s) => s.result.net);
  const miles = sum((s) => s.result.totalMiles);
  const withPaid = inWindow.filter((s) => s.result.unpaid);
  const unpaidMiles = withPaid.reduce((t, s) => t + s.result.unpaid.miles, 0);
  const unpaidCost = withPaid.reduce((t, s) => t + s.result.unpaid.cost, 0);
  const milesWithPaid = withPaid.reduce((t, s) => t + s.result.totalMiles, 0);

  return {
    count: inWindow.length,
    hours,
    earnings,
    net,
    miles,
    grossPerHour: earnings / hours,
    netPerHour: net / hours,
    unpaid: withPaid.length
      ? { miles: unpaidMiles, cost: unpaidCost, share: unpaidMiles / milesWithPaid, shifts: withPaid.length }
      : null,
  };
}
