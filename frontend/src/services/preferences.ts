/** Small choices kept in this browser. Like saved places, they are never sent. */

import type { ActiveRide, Place } from '../types/ui';

export type Theme = 'auto' | 'light' | 'dark';

/** After this long, a ride that was never ended is surely over. */
const RIDE_EXPIRES_MS = 3 * 60 * 60_000;

function read(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    // Storage can be blocked. The app then starts with its defaults.
    return null;
  }
}

function write(name: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  } catch {
    // The choice still works until the app is closed.
  }
}

export function loadTheme(): Theme {
  const saved = read('route90.theme');
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

export const saveTheme = (theme: Theme) => {
  write('route90.theme', theme === 'auto' ? null : theme);
};

/** Whether to look for this phone's location when the app opens. */
export const loadLocationOn = () => read('route90.location') === 'on';

export const saveLocationOn = (on: boolean) => {
  write('route90.location', on ? 'on' : null);
};

/** Phones close apps in the background, so a ride has to outlive that. */
export function loadRide(now: number): ActiveRide | null {
  try {
    const ride = JSON.parse(read('route90.ride') ?? 'null') as ActiveRide | null;
    if (!ride?.journey.rides[0].tripId || !Array.isArray(ride.boarded)) return null;
    return now - ride.startedAt < RIDE_EXPIRES_MS ? ride : null;
  } catch {
    return null;
  }
}

export const saveRide = (ride: ActiveRide | null) => {
  write('route90.ride', ride && JSON.stringify(ride));
};

const MOST_RECENT = 5;

/** Places searched for lately, newest first. */
export function loadRecent(): Place[] {
  try {
    const saved: unknown = JSON.parse(read('route90.recent') ?? '[]');
    return Array.isArray(saved) ? (saved as Place[]).filter((place) => place.stopIds.length) : [];
  } catch {
    return [];
  }
}

export function saveRecent(place: Place) {
  const others = loadRecent().filter((item) => item.stopIds[0] !== place.stopIds[0]);
  write('route90.recent', JSON.stringify([place, ...others].slice(0, MOST_RECENT)));
}
