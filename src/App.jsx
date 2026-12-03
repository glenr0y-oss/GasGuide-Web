import { useState } from 'react';
import { VehicleProvider } from './context/VehicleContext';
import { ProProvider, usePro } from './context/ProContext';
import { PreferencesProvider } from './context/PreferencesContext';
import TripCostScreen from './screens/TripCostScreen';
import DriveScreen from './screens/DriveScreen';
import StationMapScreen from './screens/StationMapScreen';
import VehicleProfileScreen from './screens/VehicleProfileScreen';
import SettingsScreen from './screens/SettingsScreen';
import './theme.css';
import './App.css';

const TABS = [
  { id: 'trip', label: 'Trip Cost', icon: '⛽', Component: TripCostScreen },
  // Drive: Your numbers (glance at a ping) · Check an offer · Shifts (SPEC §16)
  { id: 'drive', label: 'Drive', icon: '⚖️', Component: DriveScreen },
  { id: 'map', label: 'Stations', icon: '📍', Component: StationMapScreen },
  { id: 'vehicle', label: 'Vehicle', icon: '🚗', Component: VehicleProfileScreen },
  { id: 'settings', label: 'Settings', icon: '⚙️', Component: SettingsScreen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('trip');
  const ActiveScreen = TABS.find((t) => t.id === activeTab).Component;

  return (
    <ProProvider>
      <PreferencesProvider>
        <VehicleProvider>
          <AppShell activeTab={activeTab} setActiveTab={setActiveTab} ActiveScreen={ActiveScreen} />
        </VehicleProvider>
      </PreferencesProvider>
    </ProProvider>
  );
}

function AppShell({ activeTab, setActiveTab, ActiveScreen }) {
  const { isPro } = usePro();

  return (
    <div className={`app-shell ${isPro ? 'pro-theme' : ''}`}>
      <header className="app-header">
        <img src="/icon.png" alt="" className="app-logo" />
        <span className="app-title">GasGuide</span>
      </header>

      {/* Keyed by tab so every tab opens scrolled to the top. Without the
          key the one scroll container kept the last tab's position, and
          "Check an offer" could open with its autofocused Payout field hidden
          under the pinned verdict card. */}
      <main className="app-content" key={activeTab}>
        <ActiveScreen />
      </main>

      <nav className="tab-bar">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <span className="tab-icon">{tab.icon}</span>
            <span className="tab-label">{tab.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
