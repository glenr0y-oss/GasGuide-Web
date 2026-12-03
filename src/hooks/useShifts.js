import { useEffect, useState } from 'react';
import { readJson, writeJson } from '../utils/storage';

// Logged shifts for the Truth Report. Kept on this device only, like the
// fill-up log; storage failures are survivable (see utils/storage.js).

export const SHIFTS_STORAGE_KEY = 'gasguide.shifts';

function loadShifts() {
  const stored = readJson(SHIFTS_STORAGE_KEY, []);
  return Array.isArray(stored) ? stored.filter((s) => s && s.id && s.date && s.result) : [];
}

export function useShifts() {
  const [shifts, setShifts] = useState(loadShifts);

  useEffect(() => {
    writeJson(SHIFTS_STORAGE_KEY, shifts);
  }, [shifts]);

  function addShift(shift) {
    setShifts((current) =>
      [...current, shift].sort((a, b) => (a.date === b.date ? b.savedAt - a.savedAt : a.date < b.date ? 1 : -1))
    );
  }

  function removeShift(id) {
    setShifts((current) => current.filter((s) => s.id !== id));
  }

  return { shifts, addShift, removeShift };
}
