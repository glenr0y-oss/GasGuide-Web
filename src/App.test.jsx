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
    tab('Worth it');
    const offerMain = document.querySelector('.app-content');
    // A fresh scroll container per tab, so no scroll position carries over.
    expect(offerMain).not.toBe(vehicleMain);
    expect(offerMain.scrollTop).toBe(0);
  });

  it('puts the cursor in Payout when Worth it? opens', () => {
    render(<App />);
    tab('Worth it');
    expect(document.activeElement).toBe(screen.getByLabelText('Payout'));
  });
});
