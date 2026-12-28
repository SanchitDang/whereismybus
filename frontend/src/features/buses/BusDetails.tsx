import { useState } from 'react';

import { MapLinks } from '../../components/MapLinks';
import { PanelHeading } from '../../components/PanelHeading';
import { StopSide } from '../../components/StopSide';
import type { Journey, RouteStop, TripResponse, TripStop, Vehicle } from '../../types/api';
import { branchNames, busNumber, motionText, shortHeadsign } from '../../utils/live';
import { isLeft, journeyOnBus, nextStop, waitsAt } from '../../utils/ride';
import { formatAge, formatTime, lateness, minutesUntil } from '../../utils/time';
import { StopList } from '../ride/StopList';

interface Props {
  vehicle: Vehicle;
  /** `null` until it loads, or if the trip is unknown. */
  trip: TripResponse | null;
  /** What the same bus does next, if passengers can stay onboard. */
  nextTrip: TripResponse | null;
  stops: RouteStop[];
  /** Saved stops with their names, such as "Home". */
  savedStops: ReadonlyMap<string, string | null>;
  /** The stop closest to this phone, if one is near. */
  nearestStopId: string | null;
  now: number;
  /** Whether the phone is moving with this bus. */
  isOnBoard: boolean;
  onRide: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
  onClose: () => void;
}

export function BusDetails(props: Props) {
  const { vehicle, trip, nextTrip, stops, savedStops, nearestStopId, now, isOnBoard } = props;
  const { onRide, onSelectStop, onClose } = props;
  const [choosing, setChoosing] = useState(isOnBoard);
  const next = trip && nextStop(trip);
  const following = trip?.nextTrip;

  const notes = new Map<string, string>();
  for (const [id, label] of savedStops) notes.set(id, label ?? 'Favourite');
  if (nearestStopId !== null && !notes.has(nearestStopId)) notes.set(nearestStopId, 'Nearest you');

  // The first of this traveller's own stops that the bus still has to reach.
  const own = trip?.stops.find((stop) => isLeft(stop) && notes.has(stop.id));

  const pick = (id: string) => {
    if (!choosing || !trip) {
      onSelectStop(id);
      return;
    }
    const journey = journeyOnBus(trip, nextTrip, id);
    if (journey) onRide(journey);
  };

  return (
    <section data-branch={vehicle.branch}>
      <PanelHeading
        title={`Bus ${busNumber(vehicle)}`}
        subtitle={vehicle.headsign ? shortHeadsign(vehicle.headsign) : 'Destination not known'}
        onClose={onClose}
      />
      {vehicle.freshness !== 'live' && (
        <p className="warning">
          This position is not live. The bus has probably moved since this report.
        </p>
      )}
      {next && (
        <div className="arrival">
          <span>Next stop</span>
          <strong>{next.name}</strong>
          <StopSide stopId={next.id} stops={stops} warn />
          <ArrivalTime stop={next} now={now} />
        </div>
      )}
      {own && own.id !== next?.id && (
        <div className="arrival own">
          <span>{ownStopText(notes.get(own.id))}</span>
          <strong>{own.name}</strong>
          <StopSide stopId={own.id} stops={stops} warn />
          <ArrivalTime stop={own} now={now} />
        </div>
      )}
      <p className="hint">
        {branchNames[vehicle.branch]} branch. {motionText(vehicle)}.{' '}
        {vehicle.reportedAt !== null && vehicle.ageSeconds !== null
          ? `Reported ${formatAge(vehicle.ageSeconds)}.`
          : 'Report time unknown.'}
      </p>
      {trip && (
        <>
          {choosing ? (
            <div className="panel-heading">
              <h3>{isOnBoard ? "You're on this bus. " : ''}Where do you get off?</h3>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setChoosing(false);
                }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="button primary wide"
              onClick={() => {
                setChoosing(true);
              }}
            >
              I&apos;m on this bus
            </button>
          )}
          <StopList
            tripStops={trip.stops}
            stops={stops}
            nextId={next?.id ?? null}
            notes={notes}
            action={choosing ? 'Get off at' : 'Show'}
            onSelect={pick}
          />
          {following?.stayOnboard && (
            <p className="hint">
              Stay onboard for {shortHeadsign(following.headsign)}, scheduled to leave at{' '}
              {formatTime(following.scheduledDeparture)}
            </p>
          )}
          {choosing && nextTrip && (
            <StopList
              tripStops={nextTrip.stops.slice(1)}
              stops={stops}
              nextId={null}
              notes={notes}
              action="Get off at"
              onSelect={pick}
            />
          )}
        </>
      )}
      <MapLinks place={vehicle} />
    </section>
  );
}

const ownStopText = (note: string | undefined) =>
  note === 'Nearest you'
    ? 'At the stop nearest you'
    : note === 'Favourite'
      ? 'At your favourite stop'
      : `At your ${(note ?? 'saved').toLowerCase()} stop`;

function ArrivalTime({ stop, now }: { stop: TripStop; now: number }) {
  // The estimate for a stop with a wait is for leaving it.
  const { scheduledDeparture: scheduled, estimatedTime: estimated } = stop;
  const waits = waitsAt(stop);
  if (estimated === null) {
    return (
      <span>
        {waits ? 'Scheduled to leave at' : 'Scheduled'} {formatTime(scheduled)}, no live time
      </span>
    );
  }
  const minutes = minutesUntil(estimated, now);
  const difference = lateness(scheduled, estimated);
  return (
    <span>
      {waits
        ? `Waits here, leaves ${minutes < 1 ? 'now' : `in ${minutes} min`}`
        : minutes < 1
          ? 'Due now'
          : `In ${minutes} min`}
      , estimated {formatTime(estimated)}
      {difference && (
        <>
          , <span className="late">{difference}</span>
        </>
      )}
    </span>
  );
}
