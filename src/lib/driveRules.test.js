import { describe, expect, it } from 'vitest';
import {
  CHEAT_SHEET_MILES,
  DRIVE_STYLES,
  MILES_PER_MINUTE,
  ceilCents,
  computeAcceptRules,
  costPerMile,
  matchStyle,
} from './driveRules';
import { computeOffer } from './offerMath';

// The SPEC §13 Camry: EPA 32 mpg, logged $3.29/gal.
const CAMRY = { fuelEconomy: 32, pricePerUnit: 3.29 };
const DEFAULT_FLOORS = { hourly: '18', perMile: '1.00', minFare: '', maxPickupMinutes: '' };

describe('costPerMile', () => {
  it('is price ÷ mpg, plus wear when it is on', () => {
    expect(costPerMile(CAMRY)).toEqual({ fuel: 0.1028125, wear: 0, total: 0.1028125 });
    const withWear = costPerMile({ ...CAMRY, wearEnabled: true, wearCentsPerMile: '10' });
    expect(withWear.wear).toBeCloseTo(0.1, 10);
    expect(withWear.total).toBeCloseTo(0.2028125, 10);
  });

  it('needs both a fuel economy and a price', () => {
    expect(costPerMile({ fuelEconomy: null, pricePerUnit: 3.29 })).toBeNull();
    expect(costPerMile({ fuelEconomy: 32, pricePerUnit: 0 })).toBeNull();
  });

  it('refuses a broken wear value instead of treating it as zero', () => {
    expect(costPerMile({ ...CAMRY, wearEnabled: true, wearCentsPerMile: 'abc' })).toBeNull();
  });
});

describe('computeAcceptRules', () => {
  it('works the floors back to what the ping must pay', () => {
    const r = computeAcceptRules({ ...CAMRY, floors: DEFAULT_FLOORS });
    expect(r.ok).toBe(true);
    expect(r.perTripMile).toBeCloseTo(1.1028125, 10); // 10.3¢ gas + $1.00 floor
    expect(r.perTripMinute).toBeCloseTo(0.3 + 0.1028125 * MILES_PER_MINUTE, 10); // $18/hr + gas at 30 mph
    expect(MILES_PER_MINUTE).toBe(0.5);
    expect(r.minFare).toBeNull();
  });

  it('keeps pickups separate: their own limit and their own cost', () => {
    const r = computeAcceptRules({ ...CAMRY, floors: { ...DEFAULT_FLOORS, maxPickupMinutes: '8' } });
    expect(r.pickup.maxMinutes).toBe(8);
    expect(r.pickup.costPerMile).toBeCloseTo(0.1028125, 10);
    expect(r.pickup.costPerMinute).toBeCloseTo(0.05140625, 10);
    // pickup cost is not folded into the trip numbers
    expect(r.perTripMile).toBeCloseTo(1.1028125, 10);
  });

  it('builds a cheat sheet by trip miles, never below the minimum fare', () => {
    const r = computeAcceptRules({ ...CAMRY, floors: { ...DEFAULT_FLOORS, minFare: '5' } });
    expect(r.cheatSheet.map((row) => row.miles)).toEqual(CHEAT_SHEET_MILES);
    expect(r.cheatSheet[0].minPay).toBe(5); // 3 mi × $1.10 = $3.31 → lifted to the $5 minimum
    expect(r.cheatSheet[1].minPay).toBeCloseTo(5.5140625, 10); // 5 mi
    expect(r.cheatSheet[4].minPay).toBeCloseTo(22.05625, 10); // 20 mi
  });

  it('agrees with the verdict: an offer paying exactly the rules is not under a floor', () => {
    const floors = { hourly: '18', perMile: '1.00' };
    const rules = computeAcceptRules({ ...CAMRY, floors });
    // 6 trip miles at a pace where the per-mile rule is the binding one
    const miles = 6;
    const minutes = 12; // 30 mph, the speed the per-minute rule assumes
    const payout = Math.max(rules.perTripMile * miles, rules.perTripMinute * minutes);
    const verdict = computeOffer({ payout, offerMiles: miles, offerMinutes: minutes, returnMiles: '', ...CAMRY, floors });
    expect(verdict.verdict).toBe('take');
    expect(verdict.perMile).toBeGreaterThanOrEqual(1 - 1e-9);
    expect(verdict.hourly).toBeGreaterThanOrEqual(18 - 1e-9);
  });

  it('a cent under the per-mile rule is under the per-mile floor', () => {
    const floors = { hourly: '0', perMile: '1.00' };
    const rules = computeAcceptRules({ ...CAMRY, floors });
    const verdict = computeOffer({
      payout: rules.perTripMile * 10 - 0.01,
      offerMiles: 10,
      offerMinutes: 20,
      returnMiles: '',
      ...CAMRY,
      floors,
    });
    expect(verdict.perMile).toBeLessThan(1);
  });

  it('says what is missing instead of inventing numbers', () => {
    expect(computeAcceptRules({ fuelEconomy: null, pricePerUnit: 3.29, floors: DEFAULT_FLOORS }).missing).toEqual(['fuelEconomy']);
    expect(computeAcceptRules({ ...CAMRY, floors: { ...DEFAULT_FLOORS, hourly: 'x' } }).missing).toEqual(['floors']);
    expect(computeAcceptRules({ ...CAMRY, floors: { ...DEFAULT_FLOORS, maxPickupMinutes: '-3' } }).missing).toEqual(['floors']);
    expect(
      computeAcceptRules({ ...CAMRY, floors: DEFAULT_FLOORS, wearEnabled: true, wearCentsPerMile: '' }).missing
    ).toEqual(['wear']);
  });

  it('includes wear when it is on', () => {
    const r = computeAcceptRules({ ...CAMRY, floors: DEFAULT_FLOORS, wearEnabled: true, wearCentsPerMile: '10' });
    expect(r.perTripMile).toBeCloseTo(1.2028125, 10);
  });
});

describe('drive styles', () => {
  it('Ant leads with time and is looser per mile; Cherry Picker leads with distance and sets a minimum fare', () => {
    expect(DRIVE_STYLES.ant.lead).toBe('minute');
    expect(DRIVE_STYLES.cherry.lead).toBe('mile');
    expect(Number(DRIVE_STYLES.ant.floors.perMile)).toBeLessThan(Number(DRIVE_STYLES.cherry.floors.perMile));
    expect(Number(DRIVE_STYLES.cherry.floors.minFare)).toBeGreaterThan(0);
    expect(Number(DRIVE_STYLES.cherry.floors.maxPickupMinutes)).toBeLessThan(Number(DRIVE_STYLES.ant.floors.maxPickupMinutes));
  });

  it('recognizes a style from the floors, by value', () => {
    expect(matchStyle(DRIVE_STYLES.ant.floors)).toBe('ant');
    expect(matchStyle({ hourly: '18.00', perMile: '1.1', minFare: '5.00', maxPickupMinutes: '8' })).toBe('cherry');
  });

  it('changing any number makes it your own', () => {
    expect(matchStyle({ ...DRIVE_STYLES.cherry.floors, perMile: '1.15' })).toBe('own');
    expect(matchStyle({ ...DRIVE_STYLES.cherry.floors, minFare: '' })).toBe('own');
    expect(matchStyle(DEFAULT_FLOORS)).toBe('own');
    expect(matchStyle({ hourly: '18', perMile: '1.00' })).toBe('own'); // older saved floors
  });
});

describe('ceilCents', () => {
  it('rounds thresholds up so the shown number is never too low', () => {
    expect(ceilCents(1.1028125)).toBe(1.11);
    expect(ceilCents(1.1)).toBe(1.1);
    expect(ceilCents(0.35140625)).toBe(0.36);
  });
});
