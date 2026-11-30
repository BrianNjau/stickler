// Device preferences: things that belong to this phone, not the account (a laptop and a phone can
// sensibly differ). Kept in kv; no secrets.
import { useSyncExternalStore } from 'react';

import { kv } from './kv';

const SOUNDS = 'stickler.prefs.sounds';
const listeners = new Set<() => void>();
let sounds = kv.get(SOUNDS) !== '0';

export const prefs = {
  soundsOn: () => sounds,
  setSoundsOn(on: boolean) {
    sounds = on;
    kv.set(SOUNDS, on ? '1' : '0');
    listeners.forEach((l) => l());
  },
};

export function useSoundsOn(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sounds,
    () => sounds,
  );
}
