import type { Call, Journey, Ride, TripResponse, TripStop } from '../types/api';
import type { ActiveRide } from '../types/ui';

/** For someone getting on: when the bus leaves. */
export const callAt = (stop: TripStop): Call => ({
  stop,
  scheduledTime: stop.scheduledDeparture,
  estimatedTime: stop.estimatedTime,
  estimateSource: stop.estimateSource,
  status: stop.status,
});

/** For someone getting off. */
export const arrivalCallAt = (stop: TripStop): Call => ({
  ...callAt(stop),
  scheduledTime: stop.scheduledArrival,
  estimatedTime: waitsAt(stop) ? stop.estimatedArrival : stop.estimatedTime,
});

/** Whether the bus is scheduled to stand here for a while. */
export const waitsAt = (stop: TripStop) =>
  Date.parse(stop.scheduledDeparture) > Date.parse(stop.scheduledArrival);

/** When the bus gets to a stop, or leaves it if it waits there. */
export const expectedAt = (stop: TripStop) => stop.estimatedTime ?? stop.scheduledDeparture;

/** For someone getting off, who doesn't care when the bus leaves again. */
export const arrivalAt = (stop: TripStop) =>
  waitsAt(stop) ? (stop.estimatedArrival ?? stop.scheduledArrival) : expectedAt(stop);

export const isLeft = (stop: TripStop) => stop.status !== 'departed' && stop.status !== 'canceled';

/** Whether live data says where on its trip the bus is. */
export const isTracked = (trip: TripResponse) =>
  trip.vehicle?.freshness === 'live' && trip.stops.some((stop) => stop.status !== 'scheduled');

/** The stop the bus reaches next. `null` if that isn't known. */
export const nextStop = (trip: TripResponse): TripStop | null =>
  isTracked(trip) ? (trip.stops.find(isLeft) ?? null) : null;

/** Stops still to come, up to and including the given one. */
function stopsUntil(trip: TripResponse, stopId: string): number {
  const end = trip.stops.findIndex((stop) => stop.id === stopId);
  return trip.stops.slice(0, end + 1).filter(isLeft).length;
}

const hasLeft = (trip: TripResponse, stopId: string) =>
  trip.stops.find((stop) => stop.id === stopId)?.status === 'departed';

export type RidePhase =
  /** The bus has not reached the stop to get on at. */
  | { kind: 'waiting'; stopsAway: number | null }
  /** The bus has gone from there, and we don't know if they are on it. */
  | { kind: 'missed' }
  /** `stopsLeft` counts the stop to get off at. `null` without live data. */
  | { kind: 'riding'; stopsLeft: number | null; next: TripStop | null }
  | { kind: 'arrived' };

export interface RideState {
  /** Which ride of the journey is now under way. */
  leg: 0 | 1;
  phase: RidePhase;
}

/** `trips` holds the live trip of each ride, or `null` until it loads. */
export function rideState(
  { journey, boarded }: Pick<ActiveRide, 'journey' | 'boarded'>,
  trips: (TripResponse | null)[],
): RideState {
  const [first, second] = trips;
  const stays = journey.transfer === 'stay_onboard';
  // The bus takes up its next trip only when the first one is over.
  const firstIsOver =
    journey.rides.length > 1 &&
    (Boolean(first && hasLeft(first, journey.rides[0].alight.stop.id)) ||
      Boolean(stays && second?.vehicle && !first?.vehicle));
  const leg = firstIsOver ? 1 : 0;
  const ride = journey.rides[leg] ?? journey.rides[0];
  const trip = trips[leg] ?? null;
  const onBus = boarded[leg] === true || (leg === 1 && stays && boarded[0] === true);

  if (!trip) {
    return {
      leg,
      phase: onBus
        ? { kind: 'riding', stopsLeft: null, next: null }
        : { kind: 'waiting', stopsAway: null },
    };
  }
  if (!onBus) {
    if (hasLeft(trip, ride.board.stop.id)) return { leg, phase: { kind: 'missed' } };
    const stopsAway = isTracked(trip) ? stopsUntil(trip, ride.board.stop.id) : null;
    return { leg, phase: { kind: 'waiting', stopsAway } };
  }
  const isLastLeg = leg === journey.rides.length - 1;
  if (isLastLeg && hasLeft(trip, ride.alight.stop.id)) return { leg, phase: { kind: 'arrived' } };

  let stopsLeft = isTracked(trip) ? stopsUntil(trip, ride.alight.stop.id) : null;
  // Staying onboard, so count on to the final stop.
  if (stopsLeft !== null && leg === 0 && stays) {
    stopsLeft = second ? stopsLeft + stopsBetween(second, journey.rides[1]) : null;
  }
  return { leg, phase: { kind: 'riding', stopsLeft, next: nextStop(trip) } };
}

/** Stops after getting on, up to and including the one to get off at. */
function stopsBetween(trip: TripResponse, ride: Ride): number {
  const index = (id: string) => trip.stops.findIndex((stop) => stop.id === id);
  return index(ride.alight.stop.id) - index(ride.board.stop.id);
}

/** A journey for someone already on a bus, to a stop on this trip or the next. */
export function journeyOnBus(
  trip: TripResponse,
  nextTrip: TripResponse | null,
  stopId: string,
): Journey | null {
  const from = trip.stops.find(isLeft) ?? trip.stops[0];
  const ride = (on: TripResponse, start: TripStop | undefined, end: TripStop | undefined) =>
    start && end
      ? {
          tripId: on.id,
          headsign: on.headsign,
          branch: on.branch,
          vehicle: on.vehicle,
          board: callAt(start),
          alight: arrivalCallAt(end),
        }
      : null;
  const here = ride(
    trip,
    from,
    trip.stops.find((stop) => stop.id === stopId && isLeft(stop)),
  );
  if (here) return { transfer: 'none', rides: [here] };
  const first = ride(trip, from, trip.stops.at(-1));
  const second =
    nextTrip &&
    ride(
      nextTrip,
      nextTrip.stops[0],
      nextTrip.stops.find((stop) => stop.id === stopId),
    );
  return first && second ? { transfer: 'stay_onboard', rides: [first, second] } : null;
}
