// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const tab = (label) => fireEvent.click(screen.getByRole('button', { name: new RegExp(label) }));

describe('tab shell', () => {
  it('opens every tab scrolled to the top', () => {
    render(<App />);
    tab('Vehicle');
    const vehicleMain = document.querySelector('.app-content');
    vehicleMain.scrollTop = 150;
    tab('Drive');
    const offerMain = document.querySelector('.app-content');
    // A fresh scroll container per tab, so no scroll position carries over.
    expect(offerMain).not.toBe(vehicleMain);
    expect(offerMain.scrollTop).toBe(0);
  });

  it('opens Drive on Your numbers with no keyboard (nothing to type while driving)', () => {
    render(<App />);
    tab('Drive');
    expect(screen.getByRole('tab', { name: 'Your numbers' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('Take a ride when')).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });

  it('puts the cursor in Payout when Check an offer opens', () => {
    render(<App />);
    tab('Drive');
    fireEvent.click(screen.getByRole('tab', { name: 'Check an offer' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Payout'));
  });
});
