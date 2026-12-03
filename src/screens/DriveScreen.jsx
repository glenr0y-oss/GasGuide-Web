import { useState } from 'react';
import OfferScreen from './OfferScreen';
import YourNumbersPanel from '../components/drive/YourNumbersPanel';
import ShiftsPanel from '../components/drive/ShiftsPanel';

// The Drive tab, built around the three moments of a shift (SPEC.md §16):
//   before: Your numbers, the accept rules to glance at when a ping comes in
//   parked: Check an offer, the full "Worth it?" calculator
//   after:  Shifts, the Truth Report
// It opens on Your numbers, read-only, so nothing pops a keyboard up.

const SEGMENTS = [
  { id: 'numbers', label: 'Your numbers' },
  { id: 'offer', label: 'Check an offer' },
  { id: 'shifts', label: 'Shifts' },
];

export default function DriveScreen() {
  const [segment, setSegment] = useState('numbers');

  return (
    <>
      <div className="segmented-wrap">
        <div className="segmented" role="tablist" aria-label="Drive">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={segment === s.id}
              className={`segment ${segment === s.id ? 'active' : ''}`}
              onClick={() => setSegment(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div role="tabpanel" aria-label={SEGMENTS.find((s) => s.id === segment).label}>
        {segment === 'numbers' && <YourNumbersPanel />}
        {segment === 'offer' && <OfferScreen />}
        {segment === 'shifts' && <ShiftsPanel />}
      </div>
    </>
  );
}
