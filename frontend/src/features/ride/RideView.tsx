import { StopSide } from '../../components/StopSide';
import type { RouteStop, TripResponse } from '../../types/api';
import type { ActiveRide, Position } from '../../types/ui';
import { busNumber, shortHeadsign } from '../../utils/live';
import { metersBetween } from '../../utils/places';
import { type RideState, arrivalAt, expectedAt, waitsAt } from '../../utils/ride';
import { formatTime, minutesUntil } from '../../utils/time';
import { expected, lastRide } from '../journeys/JourneyDetails';
import { StopList } from './StopList';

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
  onBoarded: (boarded: boolean) => void;
  onFindNext: () => void;
  onSelectBus: (id: string) => void;
  onSelectStop: (id: string) => void;
  onEnd: () => void;
}

const AT_STOP_METERS = 60;

export function RideView(props: Props) {
  const { ride, state, trips, stops, now, here, problem, confirmedByPhone } = props;
  const { onBoarded, onFindNext, onSelectBus, onSelectStop, onEnd } = props;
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

  const notes = new Map<string, string>();
  if (phase.kind !== 'riding') notes.set(current.board.stop.id, 'Get on here');
  if (leg === journey.rides.length - 1 || changesNext) {
    notes.set(getOff.id, changesNext ? 'Change buses here' : 'Get off here');
  } else notes.set(current.alight.stop.id, 'Stay onboard');

  const atNext =
    phase.kind === 'riding' && phase.next !== null && here !== null
      ? metersBetween(here, phase.next) <= AT_STOP_METERS
      : false;

  return (
    <section className="ride" data-branch={current.branch}>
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
          <div className="actions">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                onBoarded(true);
              }}
            >
              I&apos;m on the bus
            </button>
            <button type="button" className="button" onClick={onEnd}>
              End trip
            </button>
          </div>
        </>
      )}

      {phase.kind === 'missed' && (
        <>
          <p className="ride-lead" role="status">
            The bus has left your stop
          </p>
          <p className="ride-sub">Are you on it?</p>
          <div className="actions">
            <button
              type="button"
              className="button primary"
              onClick={() => {
                onBoarded(true);
              }}
            >
              Yes, I&apos;m on it
            </button>
            <button type="button" className="button" onClick={onFindNext}>
              No, find the next bus
            </button>
          </div>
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
          <div className="actions">
            {!confirmedByPhone && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  onBoarded(false);
                }}
              >
                I&apos;m not on it
              </button>
            )}
            <button type="button" className="button" onClick={onEnd}>
              End trip
            </button>
          </div>
        </>
      )}

      {phase.kind === 'arrived' && (
        <>
          <p className="ride-lead" role="status">
            You should be at your stop
          </p>
          <p className="ride-sub">The bus has passed {final.stop.name}.</p>
          <div className="actions">
            <button type="button" className="button primary" onClick={onEnd}>
              End trip
            </button>
          </div>
        </>
      )}

      {phase.kind === 'riding' && confirmedByPhone && (
        <p className="hint">Your phone is moving with this bus.</p>
      )}
      <div className="ride-bus">
        <span className="headsign">{shortHeadsign(current.headsign)}</span>
        {vehicle && (
          <button
            type="button"
            className="button"
            onClick={() => {
              onSelectBus(vehicle.id);
            }}
          >
            Bus {busNumber(vehicle)}
          </button>
        )}
      </div>
      {trip && (
        <StopList
          tripStops={until(trip, current.alight.stop.id)}
          stops={stops}
          nextId={phase.kind === 'riding' ? (phase.next?.id ?? null) : null}
          notes={notes}
          action="Show"
          onSelect={onSelectStop}
        />
      )}
      {leg === 0 && journey.rides[1] && trips[1] && (
        <>
          <h3 data-branch={journey.rides[1].branch}>
            {journey.transfer === 'stay_onboard' ? 'Then, on the same bus: ' : 'Then change to '}
            <span className="headsign">{shortHeadsign(journey.rides[1].headsign)}</span>
          </h3>
          <StopList
            tripStops={until(trips[1], final.stop.id)}
            stops={stops}
            nextId={null}
            notes={new Map([[final.stop.id, 'Get off here']])}
            action="Show"
            onSelect={onSelectStop}
          />
        </>
      )}
    </section>
  );
}

const endOf = (trip: TripResponse, fallback: string) => {
  const last = trip.stops.at(-1);
  return last ? expectedAt(last) : fallback;
};

const until = (trip: TripResponse, stopId: string) => {
  const end = trip.stops.findIndex((stop) => stop.id === stopId);
  return end < 0 ? trip.stops : trip.stops.slice(0, end + 1);
};
