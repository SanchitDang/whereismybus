import type { Fix, Position } from '../types/ui';
import { metersBetween } from './places';

/** Where a bus was, with its time by this device's clock. */
export interface Sighting extends Position {
  time: number;
}

/** Bus reports are often half a minute old, so they are compared with where the
 * phone was at that same moment, not with where it is now. */
const LONGEST_GAP_MS = 40_000;
const RECENT_MS = 4 * 60_000;
const CLOSE_METERS = 50;
/** Someone at a stop is close to a bus too. Riding means moving along with it. */
const TOGETHER_METERS = 200;

/** Where the phone was at a moment, between the readings on either side. */
export function positionAt(track: readonly Fix[], time: number): Fix | null {
  const after = track.findIndex((fix) => fix.time >= time);
  const next = track[after];
  const previous = track[after - 1];
  if (!next) return null;
  if (next.time === time) return next;
  if (!previous || next.time - previous.time > LONGEST_GAP_MS) return null;
  const share = (time - previous.time) / (next.time - previous.time);
  const between = (a: number, b: number) => a + share * (b - a);
  return {
    time,
    latitude: between(previous.latitude, next.latitude),
    longitude: between(previous.longitude, next.longitude),
    accuracy: Math.max(previous.accuracy, next.accuracy),
  };
}

/** Average metres between phone and bus while they travelled together, or
 * `null` if they didn't. */
function apart(track: readonly Fix[], sightings: readonly Sighting[], now: number): number | null {
  const pairs = sightings
    .filter((sighting) => now - sighting.time <= RECENT_MS)
    .flatMap((bus) => {
      const phone = positionAt(track, bus.time);
      return phone ? [{ bus, phone, meters: metersBetween(bus, phone) }] : [];
    });
  // Count back from the latest report to the last time they were apart.
  let start = pairs.length;
  while (start > 0) {
    const pair = pairs[start - 1];
    if (!pair || pair.meters > CLOSE_METERS + Math.min(pair.phone.accuracy, 50)) break;
    start -= 1;
  }
  const together = pairs.slice(start);
  const first = together[0];
  const last = together.at(-1);
  if (!first || !last || together.length < 2) return null;
  if (metersBetween(first.phone, last.phone) < TOGETHER_METERS) return null;
  return together.reduce((sum, pair) => sum + pair.meters, 0) / together.length;
}

/** The bus this phone is travelling with, if there is one. */
export function busWithPhone(
  track: readonly Fix[],
  buses: ReadonlyMap<string, readonly Sighting[]>,
  now: number,
): string | null {
  let best: { id: string; meters: number } | null = null;
  for (const [id, sightings] of buses) {
    const meters = apart(track, sightings, now);
    if (meters !== null && (best === null || meters < best.meters)) best = { id, meters };
  }
  return best?.id ?? null;
}
