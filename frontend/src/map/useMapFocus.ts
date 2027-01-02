import { useMemo } from 'react';

import { expected } from '../features/journeys/Itinerary';
import type { Journey, RouteResponse, TripResponse, Vehicle } from '../types/api';
import type { Ends, Fix, Position, View } from '../types/ui';
import { walkStart } from '../utils/places';
import { type RideState, expectedAt, isLeft, nextStop } from '../utils/ride';
import { minutesUntil } from '../utils/time';
import type { Camera } from './RouteMap';
import type { Pin } from './markers';

interface Input {
  view: View;
  route: RouteResponse | null;
  savedStops: ReadonlyMap<string, string | null>;
  bus: Vehicle | undefined;
  busTrip: TripResponse | null;
  /** The journey being planned or ridden, with the trip of each ride. */
  journey: Journey | null;
  /** Where that journey starts and ends, beyond its stops. */
  ends: Ends | null;
  first: TripResponse | null;
  second: TripResponse | null;
  /** Set only for a journey under way. */
  ride: RideState | null;
  phone: Fix | null;
  now: number;
  /** How often the location button was pressed since the view opened. */
  located: number;
}

export interface MapFocus {
  shapeIds: string[];
  marked: ReadonlyMap<string, string | null>;
  ahead: ReadonlySet<string> | null;
  camera: Camera | null;
  pins: Pin[];
  walks: [Position, Position][];
}

/** Decides what the map stresses and where it looks, for what is open now. */
export function useMapFocus(input: Input): MapFocus {
  const {
    view,
    route,
    savedStops,
    bus,
    busTrip,
    journey,
    ends,
    first,
    second,
    ride,
    phone,
    located,
    now,
  } = input;
  const leg = ride?.leg ?? 0;
  const phase = ride?.phase.kind ?? null;
  // Changes once a minute, so the labels aren't redrawn every second.
  const ridden = journey?.rides[leg] ?? journey?.rides[0];
  const boardStop = ride
    ? [first, second][leg]?.stops.find((stop) => stop.id === ridden?.board.stop.id)
    : undefined;
  const boards = boardStop ? expectedAt(boardStop) : ridden && expected(ridden.board);
  const minutes = boards === undefined ? null : Math.max(0, minutesUntil(boards, now));
  // The bus moves often, but only its trip matters to the drawing.
  const hasBus = bus !== undefined;

  const drawing = useMemo(() => {
    const marked = new Map<string, string | null>();
    // Two facing stops can belong to one place. One label is enough.
    const used = new Set<string>();
    for (const [id, label] of savedStops) {
      marked.set(id, label !== null && used.has(label) ? null : label);
      if (label !== null) used.add(label);
    }
    const shapes = (...trips: (TripResponse | null)[]) =>
      trips.flatMap((trip) => (trip?.shapeId ? [trip.shapeId] : []));

    if (journey) {
      const [ride1, ride2] = journey.rides;
      const ahead = new Set<string>();
      const add = (trip: TripResponse | null, from: string, to: string) => {
        if (!trip) return;
        const index = (id: string) => trip.stops.findIndex((stop) => stop.id === id);
        for (const stop of trip.stops.slice(index(from), index(to) + 1)) {
          if (isLeft(stop)) ahead.add(stop.id);
        }
      };
      if (leg === 0) add(first, ride1.board.stop.id, ride1.alight.stop.id);
      if (ride2) add(second, ride2.board.stop.id, ride2.alight.stop.id);
      if (phase !== 'riding' && phase !== 'arrived') {
        marked.set(
          (journey.rides[leg] ?? ride1).board.stop.id,
          minutes === null
            ? 'Get on'
            : minutes < 1
              ? 'Get on, bus due now'
              : `Get on, bus in ${minutes} min`,
        );
      }
      marked.set((ride2 ?? ride1).alight.stop.id, 'Get off');
      if (ride2 && leg === 0 && journey.transfer === 'change_buses') {
        marked.set(ride2.board.stop.id, 'Change buses');
      }
      return {
        shapeIds: leg === 0 ? shapes(first, second) : shapes(second),
        marked,
        ahead: first ? ahead : null,
      };
    }
    if (hasBus && busTrip) {
      const next = nextStop(busTrip);
      if (next) marked.set(next.id, 'Next stop');
      return {
        shapeIds: shapes(busTrip),
        marked,
        ahead: new Set(busTrip.stops.filter(isLeft).map((stop) => stop.id)),
      };
    }
    return { shapeIds: [], marked, ahead: null };
  }, [savedStops, journey, first, second, leg, phase, minutes, hasBus, busTrip]);

  const board = journey?.rides[0].board.stop;
  const alight = (journey?.rides[1] ?? journey?.rides[0])?.alight.stop;
  const isWalking = ride === null || (leg === 0 && phase === 'waiting');
  const origin =
    !board || !isWalking
      ? null
      : ride || ends?.from.here
        ? walkStart(phone, ends?.from, board)
        : (ends?.from.position ?? null);
  const around = useMemo(() => {
    const pins: Pin[] = [];
    const walks: [Position, Position][] = [];
    if (ends?.from.position && !ends.from.here) {
      pins.push({ ...ends.from.position, kind: 'from', label: `Start: ${ends.from.label}` });
    }
    if (ends?.to.position) {
      pins.push({ ...ends.to.position, kind: 'to', label: `End: ${ends.to.label}` });
      if (alight) walks.push([alight, ends.to.position]);
    }
    if (origin && board) walks.push([origin, board]);
    return { pins, walks };
  }, [ends, origin, board, alight]);

  return { ...drawing, ...around, camera: look() };

  function look(): Camera | null {
    if (located > 0 && phone) return { key: `phone ${located}`, points: [phone] };
    if (view.kind === 'bus') {
      if (!bus) return null;
      const next = busTrip && nextStop(busTrip);
      return { key: `bus ${bus.id} ${next !== null}`, points: next ? [bus, next] : [bus] };
    }
    if (view.kind === 'stop') {
      const stop = route?.stops.find((item) => item.id === view.id);
      return stop ? { key: `stop ${stop.id}`, points: [stop] } : null;
    }
    if (journey) {
      const calls = journey.rides.flatMap((item) => [item.board.stop, item.alight.stop]);
      const between: Position[] = [first, second]
        .flatMap((trip) => trip?.stops ?? [])
        .filter((stop) => drawing.ahead?.has(stop.id));
      // Following takes over once they are on the bus.
      if (phase === 'riding') return null;
      const [board] = calls;
      if (phase === 'waiting' && board) {
        return {
          key: `wait ${board.id} ${phone !== null}`,
          points: phone ? [board, phone] : [board],
        };
      }
      return {
        key: `trip ${journey.rides.map((item) => item.tripId).join()} ${between.length > 0}`,
        points: [...calls, ...between, ...around.pins],
      };
    }
    if (!route) return null;
    return {
      key: 'route',
      points: route.shapes.flatMap((shape) =>
        shape.points.map(([latitude, longitude]) => ({ latitude, longitude })),
      ),
    };
  }
}
