import type { RouteStop } from '../types/api';
import type { Place, Position } from '../types/ui';

/** Every pair of stops facing each other on Route 90 is within this distance. */
const ACROSS_THE_STREET_METERS = 60;
/** How far someone may want to walk to a stop. */
const WALK_METERS = 800;
/** The most stops the server accepts for one place. */
const MAX_STOPS = 6;

/** Other stops of the same branch beside this one, usually across the street. */
export function stopsBeside(stop: RouteStop, stops: RouteStop[]): RouteStop[] {
  return stops.filter(
    (other) =>
      other.id !== stop.id &&
      other.branches.some((branch) => stop.branches.includes(branch)) &&
      metersBetween(stop, other) <= ACROSS_THE_STREET_METERS,
  );
}

export function metersBetween(a: Position, b: Position): number {
  const METERS_PER_DEGREE = 111_195;
  const north = (a.latitude - b.latitude) * METERS_PER_DEGREE;
  const east =
    (a.longitude - b.longitude) * METERS_PER_DEGREE * Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot(north, east);
}

const DIRECTIONS = [
  'North',
  'Northeast',
  'East',
  'Southeast',
  'South',
  'Southwest',
  'West',
  'Northwest',
];

/** "Southeast-bound side", which tells apart two stops that face each other. */
export function sideOf(stop: RouteStop | undefined): string | null {
  // A server one release behind sends no heading at all.
  if (stop?.heading == null) return null;
  // A terminal's platforms have names, not sides.
  if (stop.name.includes('Platform')) return null;
  return `${DIRECTIONS[Math.round(stop.heading / 45) % 8] ?? 'North'}-bound side`;
}

/** A stop with those beside it, as people think of both sides as one place. */
export function placeOf(stop: RouteStop, stops: RouteStop[]): Place {
  const ids = [stop, ...stopsBeside(stop, stops)].slice(0, MAX_STOPS).map((item) => item.id);
  return {
    label: stop.name,
    detail:
      ids.length === 1
        ? `Stop ${stop.id}`
        : `Stops ${ids.slice(0, -1).join(', ')} and ${ids.at(-1) ?? ''}, both sides`,
    stopIds: ids,
  };
}

/** Finds places whose name or stop number contains every word typed. */
export function searchPlaces(text: string, stops: RouteStop[]): Place[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const listed = new Set<string>();
  const found: Place[] = [];
  for (const stop of [...stops].sort((a, b) => a.name.localeCompare(b.name))) {
    const haystack = `${stop.name} ${stop.id}`.toLowerCase();
    if (listed.has(stop.id) || !words.every((word) => haystack.includes(word))) continue;
    const place = placeOf(stop, stops);
    place.stopIds.forEach((id) => listed.add(id));
    found.push(place);
  }
  return found;
}

/** Stops within a walk of here, nearest first. Empty if there are none. */
export function placeHere(here: Position, stops: RouteStop[]): Place {
  const near = stops
    .map((stop) => ({ stop, meters: metersBetween(here, stop) }))
    .filter(({ meters }) => meters <= WALK_METERS)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, MAX_STOPS);
  return {
    label: 'Your location',
    detail: near[0] ? `Near ${near[0].stop.name}` : 'No Route 90 stop within 800 m',
    stopIds: near.map(({ stop }) => stop.id),
    here: true,
  };
}

/** A guess at the walk, as streets are longer than a straight line. */
export const walkMinutes = (meters: number) => Math.max(1, Math.ceil((meters * 1.3) / 80));

/** Beyond this, someone is surely not walking to the stop. */
const LONGEST_WALK_METERS = 2500;
/** Closer than this, they are there already. */
const AT_STOP_METERS = 40;

/** Minutes to walk to a stop, or `null` if there is no walk to speak of. */
export function walkTo(here: Position, stop: Position): number | null {
  const meters = metersBetween(here, stop);
  return meters > LONGEST_WALK_METERS || meters < AT_STOP_METERS ? null : walkMinutes(meters);
}
