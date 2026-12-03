// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { PreferencesProvider } from '../context/PreferencesContext';
import { VehicleProvider } from '../context/VehicleContext';
import DriveScreen from './DriveScreen';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function renderDrive() {
  return render(
    <PreferencesProvider>
      <VehicleProvider>
        <DriveScreen />
      </VehicleProvider>
    </PreferencesProvider>
  );
}

const openSegment = (name) => fireEvent.click(screen.getByRole('tab', { name }));
const rulesCard = () => screen.getByLabelText('Take a ride when');
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Drive · Your numbers', () => {
  // Default Camry: EPA 32 mpg combined, best nearby $3.19 (no fill-ups logged)
  // → 9.97¢/mi of gas. Default floors $18/hr, $1.00/mi.

  it('shows today\'s accept rules, rounded up so meeting them always clears the floors', () => {
    renderDrive();
    const card = within(rulesCard());
    expect(card.getByText('$1.10')).toBeTruthy(); // 1.0996875 → $1.10 per trip mile
    expect(card.getByText('per trip mile')).toBeTruthy();
    expect(card.getByText('$0.35')).toBeTruthy(); // 0.30 + 0.0498 → $0.35 per trip minute
    expect(card.getByText('per trip minute')).toBeTruthy();
  });

  it('prints where its costs come from', () => {
    renderDrive();
    expect(screen.getByText(/EPA/)).toBeTruthy();
    expect(screen.getByText(/best nearby · Northgate Gas/)).toBeTruthy();
  });

  it('picking Cherry Picker fills in its floors, a minimum fare and a pickup limit', () => {
    renderDrive();
    fireEvent.click(screen.getByRole('radio', { name: /Cherry Picker/ }));
    expect(screen.getByRole('radio', { name: /Cherry Picker/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByLabelText('Per mile').value).toBe('1.10');
    expect(screen.getByLabelText('Minimum fare').value).toBe('5');
    const card = within(rulesCard());
    expect(card.getByText('$5.00')).toBeTruthy(); // "and at least $5.00 total"
    expect(screen.getByText('8 min')).toBeTruthy(); // pickup limit
  });

  it('Cherry Picker leads with per mile; Ant leads with per minute', () => {
    renderDrive();
    fireEvent.click(screen.getByRole('radio', { name: /Cherry Picker/ }));
    let units = [...rulesCard().querySelectorAll('.rules-unit')].map((n) => n.textContent);
    expect(units).toEqual(['per trip mile', 'per trip minute']);
    fireEvent.click(screen.getByRole('radio', { name: /^Ant/ }));
    units = [...rulesCard().querySelectorAll('.rules-unit')].map((n) => n.textContent);
    expect(units).toEqual(['per trip minute', 'per trip mile']);
  });

  it('changing any number makes the style your own', () => {
    renderDrive();
    fireEvent.click(screen.getByRole('radio', { name: /Cherry Picker/ }));
    type('Per mile', '1.25');
    expect(screen.getByRole('radio', { name: /Your own/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /Cherry Picker/ }).getAttribute('aria-checked')).toBe('false');
  });

  it('keeps pickups separate from the trip numbers', () => {
    renderDrive();
    type('Max pickup (min)', '10');
    const pickup = within(screen.getByLabelText('Pickups'));
    expect(pickup.getByText('10 min')).toBeTruthy();
    expect(pickup.getByText(/Each pickup mile costs you about/)).toBeTruthy();
    // the trip rule didn't move
    expect(within(rulesCard()).getByText('$1.10')).toBeTruthy();
  });

  it('style choices survive a reload and feed the offer calculator', () => {
    renderDrive();
    fireEvent.click(screen.getByRole('radio', { name: /Cherry Picker/ }));
    cleanup();
    renderDrive();
    expect(screen.getByRole('radio', { name: /Cherry Picker/ }).getAttribute('aria-checked')).toBe('true');
    openSegment('Check an offer');
    expect(screen.getByLabelText('Minimum fare').value).toBe('5');
    type('Payout', '4.50');
    type('Miles', '2');
    type('Minutes', '8');
    expect(screen.getByText('Pays under your $5.00 minimum fare')).toBeTruthy();
  });

  it('tells drivers to glance, not type, while driving', () => {
    renderDrive();
    expect(screen.getByRole('note').textContent).toMatch(/only use GasGuide when you're parked/);
  });
});

describe('Drive · Shifts (Truth Report)', () => {
  function logShift({ earnings = '182.40', hours = '6:30', miles = '148', paid = '96' } = {}) {
    type('Earnings', earnings);
    type('Hours online', hours);
    type('Miles driven', miles);
    type('Paid trip miles', paid);
    fireEvent.click(screen.getByRole('button', { name: 'See what I kept' }));
  }

  it('starts with an explanation, not a blank screen', () => {
    renderDrive();
    openSegment('Shifts');
    expect(screen.getByText(/Log a shift below to see what you really kept/)).toBeTruthy();
  });

  it('shows what you kept per hour, with unpaid driving as its own line', () => {
    renderDrive();
    openSegment('Shifts');
    logShift();
    const report = within(screen.getByLabelText('Truth report'));
    // $182.40 − 148 mi × $3.19 ÷ 32 = $167.65 over 6.5 h → $25.79/hr
    expect(report.getByText('$25.79')).toBeTruthy();
    expect(report.getByText(/The apps paid \$28.06\/hr/)).toBeTruthy();
    expect(report.getByText('52 of 148 mi')).toBeTruthy();
    expect(report.getByText(/costing you \$5\.18 that no one paid for/)).toBeTruthy();
  });

  it('explains every problem instead of saving a bad shift', () => {
    renderDrive();
    openSegment('Shifts');
    logShift({ earnings: '', hours: 'soon', miles: '100', paid: '150' });
    expect(screen.getByText(/Enter what the apps paid you/)).toBeTruthy();
    expect(screen.getByText(/Enter hours online/)).toBeTruthy();
    expect(screen.getByText(/can’t be more than the miles you drove/)).toBeTruthy();
    expect(screen.queryByText('Past shifts')).toBeNull();
  });

  it('without paid miles, invites adding them next time', () => {
    renderDrive();
    openSegment('Shifts');
    logShift({ paid: '' });
    expect(screen.getByText(/Add paid trip miles next time/)).toBeTruthy();
  });

  it('keeps shifts on the phone across reloads, and can remove one', () => {
    renderDrive();
    openSegment('Shifts');
    logShift();
    cleanup();
    renderDrive();
    openSegment('Shifts');
    expect(screen.getByText('Past shifts')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Remove shift on/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('Past shifts')).toBeNull();
  });

  it('a losing shift is shown as a loss', () => {
    renderDrive();
    openSegment('Shifts');
    logShift({ earnings: '5', hours: '2', miles: '80', paid: '' });
    expect(screen.getByLabelText('Truth report').className).toMatch(/loss/);
  });
});

describe('shift display helpers', () => {
  it('formats dates and hours the way people say them', async () => {
    const { formatShiftDate, formatHours } = await import('../components/drive/ShiftsPanel');
    expect(formatShiftDate('2026-12-02')).toBe('Wed, Dec 2');
    expect(formatHours(6.5)).toBe('6h 30m');
    expect(formatHours(8)).toBe('8h');
    expect(formatHours(5.999)).toBe('6h');
  });
});
