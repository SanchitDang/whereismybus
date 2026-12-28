import { describe, expect, it } from 'vitest';

import { NOON, gymRide, homeRide, trip } from '../test/fixtures';
import type { Journey } from '../types/api';
import { arrivalAt, expectedAt, journeyOnBus, rideState } from './ride';

const stays: Journey = { transfer: 'stay_onboard', rides: [homeRide(), gymRide()] };
const changes: Journey = { transfer: 'change_buses', rides: [homeRide(), gymRide()] };
const ride = (journey: Journey, ...boarded: boolean[]) => ({ journey, startedAt: NOON, boarded });

describe('rideState', () => {
  it('counts the stops until the bus reaches someone waiting', () => {
    expect(rideState(ride(stays), [trip('t1', 0), trip('t2', null)])).toEqual({
      leg: 0,
      phase: { kind: 'waiting', stopsAway: 2 },
    });
  });

  it('makes no count from the schedule alone', () => {
    const { phase } = rideState(ride(stays), [trip('t1', null), trip('t2', null)]);
    expect(phase).toEqual({ kind: 'waiting', stopsAway: null });
    const riding = rideState(ride(stays, true), [trip('t1', null), trip('t2', null)]);
    expect(riding.phase).toEqual({ kind: 'riding', stopsLeft: null, next: null });
  });

  it('asks instead of assuming once the bus has left the stop', () => {
    expect(rideState(ride(stays), [trip('t1', 2), null]).phase.kind).toBe('missed');
  });

  it('counts through Meadowvale when staying onboard', () => {
    const { phase } = rideState(ride(stays, true), [trip('t1', 2), trip('t2', null)]);
    // Two left on this trip, then two after the platform.
    expect(phase).toMatchObject({ kind: 'riding', stopsLeft: 4, next: { id: '4532' } });
  });

  it('stays on the bus into the next trip, but not when changing buses', () => {
    const trips = [trip('t1', 4), trip('t2', 1)];
    expect(rideState(ride(stays, true), trips)).toMatchObject({
      leg: 1,
      phase: { kind: 'riding', stopsLeft: 2 },
    });
    expect(rideState(ride(changes, true), trips)).toMatchObject({
      leg: 1,
      phase: { kind: 'missed' },
    });
  });

  it('ends after the last stop', () => {
    const { phase } = rideState(ride(stays, true), [trip('t1', 4), trip('t2', 3)]);
    expect(phase.kind).toBe('arrived');
  });
});

describe('journeyOnBus', () => {
  it('finds a stop on this trip, or on the next one of the same bus', () => {
    const [now, next] = [trip('t1', 2), trip('t2', null)];
    expect(journeyOnBus(now, next, '6002')).toMatchObject({
      transfer: 'none',
      rides: [{ board: { stop: { id: '4532' } } }],
    });
    expect(journeyOnBus(now, next, '2208')?.transfer).toBe('stay_onboard');
    expect(journeyOnBus(now, null, '2208')).toBeNull();
  });
});

it('keeps arriving and leaving apart where a bus waits', () => {
  const [stop] = trip('t1', 0).stops;
  if (!stop) throw new Error('No stop');
  const waiting = {
    ...stop,
    scheduledArrival: '2026-12-24T12:00:00-05:00',
    scheduledDeparture: '2026-12-24T12:13:00-05:00',
    estimatedTime: '2026-12-24T12:14:00-05:00',
    estimatedArrival: '2026-12-24T12:01:00-05:00',
  };
  expect(expectedAt(waiting)).toContain('12:14');
  expect(arrivalAt(waiting)).toContain('12:01');
});
