import { describe, expect, it } from 'vitest';
import { computeShift, parseHours, summarizeShifts, validateShift } from './shifts';

const CAMRY = { fuelEconomy: 32, pricePerUnit: 3.29 };

describe('parseHours', () => {
  it.each([
    ['6.5', 6.5],
    ['6:30', 6.5],
    ['6:05', 6 + 5 / 60],
    ['6h 30m', 6.5],
    ['6h', 6],
    ['45m', 0.75],
    ['5 hrs 15 min', 5.25],
    [' 8 ', 8],
  ])('reads %s', (input, hours) => {
    expect(parseHours(input)).toBeCloseTo(hours, 10);
  });

  it.each(['', '   ', 'abc', '6:75', null])('rejects %s', (input) => {
    expect(parseHours(input)).toBeNull();
  });
});

describe('validateShift', () => {
  const good = { earnings: '182.40', hours: '6:30', totalMiles: '148', paidMiles: '96', date: '2026-12-02', today: '2026-12-02' };

  it('accepts a normal shift and parses it', () => {
    const r = validateShift(good);
    expect(r.ok).toBe(true);
    expect(r.values).toEqual({ earnings: 182.4, hours: 6.5, totalMiles: 148, paidMiles: 96 });
  });

  it('paid miles are optional', () => {
    const r = validateShift({ ...good, paidMiles: '' });
    expect(r.ok).toBe(true);
    expect(r.values.paidMiles).toBeNull();
  });

  it('names each problem in plain English', () => {
    const r = validateShift({ earnings: '', hours: '0', totalMiles: 'abc', paidMiles: '', date: '2026-12-02', today: '2026-12-02' });
    expect(Object.keys(r.errors).sort()).toEqual(['earnings', 'hours', 'totalMiles']);
  });

  it('refuses paid miles over the miles driven, a future date, and absurd numbers', () => {
    expect(validateShift({ ...good, paidMiles: '200' }).errors.paidMiles).toMatch(/can’t be more/);
    expect(validateShift({ ...good, date: '2026-12-09' }).errors.date).toMatch(/future/);
    expect(validateShift({ ...good, hours: '25' }).errors.hours).toBeTruthy();
    expect(validateShift({ ...good, earnings: '5000' }).errors.earnings).toMatch(/Typo/);
    expect(validateShift({ ...good, totalMiles: '1500' }).errors.totalMiles).toMatch(/Typo/);
  });

  it('allows a $0 shift (a bad night is still a shift)', () => {
    expect(validateShift({ ...good, earnings: '0' }).ok).toBe(true);
  });
});

describe('computeShift', () => {
  it('takes gas out of earnings and works out what you kept', () => {
    const r = computeShift({ earnings: 182.4, hours: 6.5, totalMiles: 148, paidMiles: 96, ...CAMRY });
    expect(r.fuelCost).toBeCloseTo(15.21625, 10); // 148 mi × $3.29 ÷ 32
    expect(r.net).toBeCloseTo(167.18375, 10);
    expect(r.grossPerHour).toBeCloseTo(28.0615, 3);
    expect(r.netPerHour).toBeCloseTo(25.7206, 3);
    expect(r.netPerMile).toBeCloseTo(1.1296, 3);
  });

  it('shows unpaid driving as its own line', () => {
    const r = computeShift({ earnings: 182.4, hours: 6.5, totalMiles: 148, paidMiles: 96, ...CAMRY });
    expect(r.unpaid.miles).toBe(52);
    expect(r.unpaid.share).toBeCloseTo(52 / 148, 10);
    expect(r.unpaid.cost).toBeCloseTo(52 * 0.1028125, 10); // $5.35 of gas nobody paid for
  });

  it('has no unpaid line without paid miles', () => {
    expect(computeShift({ earnings: 100, hours: 4, totalMiles: 80, ...CAMRY }).unpaid).toBeNull();
  });

  it('includes wear when it is on', () => {
    const r = computeShift({ earnings: 100, hours: 4, totalMiles: 100, ...CAMRY, wearEnabled: true, wearCentsPerMile: '10' });
    expect(r.wearCost).toBeCloseTo(10, 10);
    expect(r.net).toBeCloseTo(100 - 10.28125 - 10, 10);
  });

  it('can go negative — a losing shift is reported, not hidden', () => {
    const r = computeShift({ earnings: 5, hours: 2, totalMiles: 80, ...CAMRY });
    expect(r.net).toBeLessThan(0);
  });

  it('needs a fuel economy and price', () => {
    expect(computeShift({ earnings: 100, hours: 4, totalMiles: 80, fuelEconomy: null, pricePerUnit: 3.29 })).toBeNull();
  });
});

describe('summarizeShifts', () => {
  const shift = (date, earnings, hours, miles, paid = null) => ({
    date,
    result: computeShift({ earnings, hours, totalMiles: miles, paidMiles: paid, ...CAMRY }),
  });

  it('totals the last 7 days, today included, and nothing older', () => {
    const shifts = [
      shift('2026-12-02', 180, 6, 140, 90),
      shift('2026-11-26', 100, 4, 80, 60), // 6 days ago: in
      shift('2026-11-25', 500, 10, 300), // 7 days ago: out
    ];
    const s = summarizeShifts(shifts, { today: '2026-12-02' });
    expect(s.count).toBe(2);
    expect(s.hours).toBe(10);
    expect(s.earnings).toBe(280);
    expect(s.grossPerHour).toBe(28);
    expect(s.unpaid.miles).toBe(70);
    expect(s.unpaid.share).toBeCloseTo(70 / 220, 10);
  });

  it('only counts unpaid driving for shifts that recorded paid miles', () => {
    const s = summarizeShifts([shift('2026-12-02', 180, 6, 140, 90), shift('2026-12-01', 100, 4, 80)], { today: '2026-12-02' });
    expect(s.unpaid.shifts).toBe(1);
    expect(s.unpaid.share).toBeCloseTo(50 / 140, 10);
  });

  it('is null with no shifts in the window', () => {
    expect(summarizeShifts([], { today: '2026-12-02' })).toBeNull();
  });
});
