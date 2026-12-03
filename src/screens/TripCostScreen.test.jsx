// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  TileLayer: () => null,
  Marker: () => null,
  useMap: () => ({ setView: () => {} }),
}));

import { PreferencesProvider } from '../context/PreferencesContext';
import { VehicleProvider } from '../context/VehicleContext';
import TripCostScreen from './TripCostScreen';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function renderScreen() {
  return render(
    <PreferencesProvider>
      <VehicleProvider>
        <TripCostScreen />
      </VehicleProvider>
    </PreferencesProvider>
  );
}

describe('Trip Cost', () => {
  it('puts Log a fill-up near the top, before the vehicle and destination steps', () => {
    const { container } = renderScreen();
    const button = screen.getByRole('button', { name: /Log a fill-up/ });
    const vehicleStep = screen.getByText('1. Vehicle');
    // DOCUMENT_POSITION_FOLLOWING (4): the vehicle step comes after the button
    expect(button.compareDocumentPosition(vehicleStep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('button').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Log a fill-up/ })).toHaveLength(1);
  });

  it('says honestly what logging does today', () => {
    renderScreen();
    expect(screen.getByText('Updates your gas price and measures your real MPG.')).toBeTruthy();
  });

  it('opens the fill-up form', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Log a fill-up/ }));
    expect(screen.getByLabelText('Price per gallon')).toBeTruthy();
  });
});
