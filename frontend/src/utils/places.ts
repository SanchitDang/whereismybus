import type { RouteStop } from '../types/api';
import type { Ends, Place, Position } from '../types/ui';
import { formatDistance } from './live';

/** Every pair of stops facing each other on Route 90 is within this distance. */
const ACROSS_THE_STREET_METERS = 60;
/** How far someone may want to walk to a stop, if there is one this close. */
const WALK_METERS = 800;
/** Beyond this, someone is surely not walking to the stop. */
export const LONGEST_WALK_METERS = 2500;
/** When even the nearest stop is a long walk, how much longer others may be. */
const EXTRA_METERS = 400;
/** Meadowvale's platforms are this close together. */
const SAME_TERMINAL_METERS = 30;
/** Between places closer than this, walking is quicker than any bus. */
const JUST_WALK_METERS = 300;
/** The server accepts a few more than this for one place. */
const MAX_STOPS = 50;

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

/** Stops that can be walked to, nearest first. The nearest alone won't do: it may
 * be on the side of the loop that goes the long way round. */
function stopsNear(position: Position, stops: RouteStop[]): RouteStop[] {
  const sorted = stops
    .map((stop) => ({ stop, meters: metersBetween(position, stop) }))
    .sort((a, b) => a.meters - b.meters);
  const nearest = sorted[0]?.meters ?? Infinity;
  const furthest = Math.min(LONGEST_WALK_METERS, Math.max(WALK_METERS, nearest + EXTRA_METERS));
  return sorted
    .filter(({ meters }) => meters <= furthest)
    .slice(0, MAX_STOPS)
    .map(({ stop }) => stop);
}

/** Says which stop is nearest, or that there is none. */
export function nearestStopText(position: Position, stops: RouteStop[]): string {
  const [nearest] = stopsNear(position, stops);
  return nearest
    ? `Nearest stop: ${nearest.name}, ${formatDistance(metersBetween(position, nearest))}`
    : `No Route 90 stop within ${formatDistance(LONGEST_WALK_METERS)}`;
}

/** An address or a spot on the map. It has no stops if none can be walked to. */
export function placeAt(
  { latitude, longitude }: Position,
  label: string,
  detail: string,
  stops: RouteStop[],
): Place {
  const position = { latitude, longitude };
  return { label, detail, position, stopIds: stopsNear(position, stops).map(({ id }) => id) };
}

export const placeHere = (here: Position, stops: RouteStop[]): Place => ({
  ...placeAt(here, 'Your location', nearestStopText(here, stops), stops),
  here: true,
});

/** Whether two suggestions stand for the same thing. */
export function isSamePlace(a: Place | null, b: Place): boolean {
  if (a === null) return false;
  if (a.position && b.position) {
    return metersBetween(a.position, b.position) < 20 && a.label === b.label;
  }
  return !a.position && !b.position && a.stopIds.some((id) => b.stopIds.includes(id));
}

/**
 * Gives every stop near both ends to one of them, because a trip can't start and
 * end at the same stop. A stop picked by name keeps its end. Otherwise the
 * closer end gets it. `null` if that leaves an end without stops, or if the two
 * are so close that a bus makes no sense.
 */
export function separate(
  { from, to }: Ends,
  stops: RouteStop[],
  terminalStopId: string | null,
): Ends | null {
  if (
    from.position &&
    to.position &&
    metersBetween(from.position, to.position) < JUST_WALK_METERS
  ) {
    return null;
  }
  const terminal = stops.find(({ id }) => id === terminalStopId);
  // To the server, Meadowvale's two platforms are one place.
  const platform = (stop: RouteStop) =>
    terminal && metersBetween(stop, terminal) <= SAME_TERMINAL_METERS ? terminal : stop;
  const near = (place: Place) =>
    place.position
      ? stopsNear(place.position, stops)
      : stops.filter(({ id }) => place.stopIds.includes(id));
  const keep = (place: Place, other: Place, winsTies: boolean): Place => {
    const { position } = place;
    if (!position) return place;
    const taken = new Set(near(other).map((stop) => platform(stop).id));
    const mine = near(place).filter((stop) => {
      const at = platform(stop);
      if (!taken.has(at.id)) return true;
      if (!other.position) return false;
      const lead = metersBetween(other.position, at) - metersBetween(position, at);
      return lead > 0 || (lead === 0 && winsTies);
    });
    return { ...place, stopIds: mine.map(({ id }) => id) };
  };
  const ends = { from: keep(from, to, true), to: keep(to, from, false) };
  const isPossible =
    ends.from.stopIds.length > 0 &&
    ends.to.stopIds.length > 0 &&
    !ends.from.stopIds.some((id) => ends.to.stopIds.includes(id));
  return isPossible ? ends : null;
}

/** A guess at the walk, as streets are longer than a straight line. */
export const exactWalkMinutes = (meters: number) => (meters * 1.3) / 80;
export const walkMinutes = (meters: number) => Math.max(1, Math.ceil(exactWalkMinutes(meters)));

/** Closer than this, they are there already. */
const AT_STOP_METERS = 40;

/** Minutes to walk to a stop, or `null` if there is no walk to speak of. */
export function walkTo(here: Position, stop: Position): number | null {
  const meters = metersBetween(here, stop);
  return meters > LONGEST_WALK_METERS || meters < AT_STOP_METERS ? null : walkMinutes(meters);
}

/** Where the walk to a trip's first stop starts. A phone that is nearby knows
 * best. Otherwise it is the place the trip was planned from. */
export function walkStart(
  phone: Position | null,
  from: Place | undefined,
  stop: Position,
): Position | null {
  const isNear = phone && metersBetween(phone, stop) <= LONGEST_WALK_METERS;
  return isNear ? phone : from?.here ? phone : (from?.position ?? phone);
}
