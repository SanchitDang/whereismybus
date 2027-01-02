/**
 * Small choices kept in this browser. Only the stops, times and walk of a trip
 * or reminder are sent, and only while alerts are on.
 */

import type { ActiveRide, Place, Reminder } from '../types/ui';
import { newId } from '../utils/ids';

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

type SavedRide = Omit<ActiveRide, 'alertId' | 'walkMinutes'> & Partial<ActiveRide>;

/** Phones close apps in the background, so a ride has to outlive that. */
export function loadRide(now: number): ActiveRide | null {
  try {
    const ride = JSON.parse(read('route90.ride') ?? 'null') as SavedRide | null;
    if (!ride?.journey.rides[0].tripId || !Array.isArray(ride.boarded)) return null;
    if (now - ride.startedAt >= RIDE_EXPIRES_MS) return null;
    // A ride saved by an older version has no alerts yet.
    return { ...ride, alertId: ride.alertId ?? newId(), walkMinutes: ride.walkMinutes ?? null };
  } catch {
    return null;
  }
}

export const saveRide = (ride: ActiveRide | null) => {
  write('route90.ride', ride && JSON.stringify(ride));
};

export const loadAlertsOn = () => read('route90.alerts') === 'on';

export const saveAlertsOn = (on: boolean) => {
  write('route90.alerts', on ? 'on' : null);
};

export function loadReminders(): Reminder[] {
  try {
    const saved: unknown = JSON.parse(read('route90.reminders') ?? '[]');
    return Array.isArray(saved)
      ? (saved as Reminder[]).filter(({ id, journey }) => id && journey.rides[0].tripId)
      : [];
  } catch {
    return [];
  }
}

export const saveReminders = (reminders: Reminder[]) => {
  write('route90.reminders', reminders.length > 0 ? JSON.stringify(reminders) : null);
};

/** The server's key that this browser last subscribed with. */
export const loadPushKey = () => read('route90.pushKey');

export const savePushKey = (key: string) => {
  write('route90.pushKey', key);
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
  // Many addresses share their nearest stop, so those go by name.
  const nameOf = (item: Place) => (item.position ? item.label : item.stopIds[0]);
  const others = loadRecent().filter((item) => nameOf(item) !== nameOf(place));
  write('route90.recent', JSON.stringify([place, ...others].slice(0, MOST_RECENT)));
}
