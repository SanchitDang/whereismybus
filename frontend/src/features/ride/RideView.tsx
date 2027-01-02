import type { ReactNode } from 'react';

import { StopSide } from '../../components/StopSide';
import type { RouteStop, TripResponse } from '../../types/api';
import type { ActiveRide, Position } from '../../types/ui';
import { busNumber } from '../../utils/live';
import { metersBetween, walkStart } from '../../utils/places';
import { type RideState, arrivalAt, expectedAt, waitsAt } from '../../utils/ride';
import { formatTime, minutesUntil } from '../../utils/time';
import { Itinerary, expected, lastRide } from '../journeys/Itinerary';

interface Props {
  ride: ActiveRide;
  state: RideState;
  trips: (TripResponse | null)[];
  stops: RouteStop[];
  now: number;
  here: Position | null;
  /** Set while the trips can't be refreshed. */
  problem: string | null;
  /** Whether the phone was seen moving with this bus. */
  confirmedByPhone: boolean;
  /** How old the times are, and whether alerts are on. */
  updated: ReactNode;
  alerts: ReactNode;
  onSelectBus: (id: string) => void;
  onSelectStop: (id: string) => void;
}

const AT_STOP_METERS = 60;

export function RideView(props: Props) {
  const { ride, state, trips, stops, now, here, problem, confirmedByPhone, updated, alerts } =
    props;
  const { onSelectBus, onSelectStop } = props;
  const { journey } = ride;
  const { leg, phase } = state;
  const current = journey.rides[leg] ?? journey.rides[0];
  const trip = trips[leg] ?? null;
  const final = lastRide(journey).alight;
  const finalStop = trips[journey.rides.length - 1]?.stops.find(({ id }) => id === final.stop.id);
  const arrives = finalStop ? arrivalAt(finalStop) : expected(final);
  const boardStop = trip?.stops.find(({ id }) => id === current.board.stop.id);
  const boards = boardStop ? expectedAt(boardStop) : expected(current.board);
  const vehicle = trip?.vehicle ?? null;
  const changesNext = leg === 0 && journey.transfer === 'change_buses';
  const getOff = changesNext ? current.alight.stop : final.stop;

  const walksFrom = walkStart(here, ride.ends?.from, journey.rides[0].board.stop);

  const atNext =
    phase.kind === 'riding' && phase.next !== null && here !== null
      ? metersBetween(here, phase.next) <= AT_STOP_METERS
      : false;

  return (
    <section className="ride" data-branch={current.branch}>
      {updated}
      {problem && <p className="warning">Not updating. {problem}</p>}

      {phase.kind === 'waiting' && (
        <>
          <p className="ride-lead" role="status">
            {minutesUntil(boards, now) < 1
              ? 'Your bus is due now'
              : `Bus in ${minutesUntil(boards, now)} min`}
          </p>
          <p className="ride-sub">
            {phase.stopsAway === null
              ? boardStop?.estimatedTime
                ? `Estimated for ${formatTime(boards)}, but it hasn't started this trip yet.`
                : `Scheduled for ${formatTime(boards)}, with no live position yet.`
              : phase.stopsAway <= 1
                ? `Your stop is its next one, at about ${formatTime(boards)}`
                : `${phase.stopsAway} stops away, at about ${formatTime(boards)}`}
          </p>
          <h3>Wait at {current.board.stop.name}</h3>
          <StopSide stopId={current.board.stop.id} stops={stops} warn />
        </>
      )}

      {phase.kind === 'missed' && (
        <>
          <p className="ride-lead" role="status">
            The bus has left your stop
          </p>
          <p className="ride-sub">Are you on it?</p>
        </>
      )}

      {phase.kind === 'riding' && (
        <>
          <p className="ride-lead" role="status">
            {phase.stopsLeft === null
              ? `Arriving about ${formatTime(arrives)}`
              : phase.stopsLeft <= 1
                ? changesNext
                  ? 'Change buses at the next stop'
                  : 'Get off at the next stop'
                : `${phase.stopsLeft} stops left`}
          </p>
          <p className="ride-sub">
            {changesNext ? 'Change' : 'Get off'} at {getOff.name},{' '}
            {phase.stopsLeft === null
              ? 'no live position right now'
              : `about ${formatTime(changesNext && trip ? endOf(trip, arrives) : arrives)}`}
          </p>
          {phase.next && (
            <p className="next-stop">
              <span>
                {atNext ? 'You are at' : 'Next stop'}
                {waitsAt(phase.next) && ', where the bus waits'}
              </span>
              <strong>{phase.next.name}</strong>
              <span>
                {waitsAt(phase.next) && 'leaves '}
                {minutesUntil(expectedAt(phase.next), now) < 1
                  ? 'now'
                  : `${waitsAt(phase.next) ? 'in ' : ''}${minutesUntil(expectedAt(phase.next), now)} min`}
              </span>
            </p>
          )}
        </>
      )}

      {phase.kind === 'arrived' && (
        <>
          <p className="ride-lead" role="status">
            You should be at your stop
          </p>
          <p className="ride-sub">The bus has passed {final.stop.name}.</p>
        </>
      )}

      {phase.kind === 'riding' && confirmedByPhone && (
        <p className="hint">Your phone is moving with this bus.</p>
      )}
      {phase.kind !== 'arrived' && phase.kind !== 'missed' && alerts}
      {vehicle && (
        <button
          type="button"
          className="button"
          onClick={() => {
            onSelectBus(vehicle.id);
          }}
        >
          Show bus {busNumber(vehicle)}
        </button>
      )}
      <Itinerary
        journey={journey}
        trips={trips}
        isUnderWay
        stops={stops}
        now={now}
        here={phase.kind === 'waiting' && leg === 0 ? walksFrom : null}
        hereLabel={walksFrom === here ? undefined : ride.ends?.from.label}
        end={ride.ends?.to ?? null}
        marker={
          phase.kind === 'riding' && phase.next
            ? { leg, stopId: phase.next.id, isThere: atNext }
            : null
        }
        others={[]}
        onPick={() => undefined}
        onSelectStop={onSelectStop}
      />
    </section>
  );
}

const endOf = (trip: TripResponse, fallback: string) => {
  const last = trip.stops.at(-1);
  return last ? expectedAt(last) : fallback;
};
