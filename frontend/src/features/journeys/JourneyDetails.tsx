import type { ReactNode } from 'react';

import { PanelHeading } from '../../components/PanelHeading';
import { NoDepartures, PredictionsWarning } from '../../components/ServiceNotices';
import type { Call, Journey, JourneysResponse, RouteStop, TripResponse } from '../../types/api';
import type { Position } from '../../types/ui';
import { formatTime, minutesLate, minutesUntil } from '../../utils/time';
import { Buses, Itinerary, expected, lastRide } from './Itinerary';

const durationOf = (journey: Journey) =>
  Math.max(1, minutesLate(expected(journey.rides[0].board), expected(lastRide(journey).alight)));

interface OptionsProps {
  response: JourneysResponse;
  now: number;
  onPick: (journey: Journey) => void;
  /** Set while there may be more to list. */
  onMore?: () => void;
}

/** The next journeys to choose from. */
export function JourneyOptions({ response, now, onPick, onMore }: OptionsProps) {
  const { journeys, canceledDepartures, predictionsStatus } = response;
  return (
    <>
      {canceledDepartures.map((time) => (
        <p key={time} className="warning">
          The {formatTime(time)} bus is cancelled.
        </p>
      ))}
      {journeys.length === 0 && <NoDepartures {...response} noun="trips" />}
      {journeys.length > 0 && <PredictionsWarning status={predictionsStatus} />}
      <ul className="options">
        {journeys.map((journey) => {
          const { board } = journey.rides[0];
          const minutes = minutesUntil(expected(board), now);
          return (
            <li key={journey.rides[0].tripId}>
              <button
                type="button"
                onClick={() => {
                  onPick(journey);
                }}
              >
                <span className="option-length">
                  {durationOf(journey)}
                  <small>min</small>
                </span>
                <span className="option-text">
                  <strong>
                    {formatTime(expected(board))} to{' '}
                    {formatTime(expected(lastRide(journey).alight))}
                  </strong>
                  <Buses journey={journey} />
                  <span>
                    <strong className={board.estimatedTime === null ? undefined : 'live'}>
                      {minutes < 1 ? 'Due now' : `In ${minutes} min`}
                    </strong>{' '}
                    from {board.stop.name}
                    {board.estimatedTime === null && ' (scheduled)'}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {onMore && (
        <button type="button" className="button wide" onClick={onMore}>
          Show later buses
        </button>
      )}
    </>
  );
}

function EarlyWarning({ board }: { board: Call }) {
  if (board.estimatedTime === null) return null;
  const early = -minutesLate(board.scheduledTime, board.estimatedTime);
  if (early < 1) return null;
  return <p className="warning">This bus is running {early} min early. Leave sooner.</p>;
}

interface DetailsProps {
  response: JourneysResponse;
  journey: Journey;
  trips: (TripResponse | null)[];
  now: number;
  stops: RouteStop[];
  here: Position | null;
  /** The reminder for this bus, or why there can be none. */
  reminder?: ReactNode;
  onPick: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
  onClose: () => void;
}

/** One journey, step by step. */
export function JourneyDetails(props: DetailsProps) {
  const { response, journey, trips, now, stops, here, reminder, onPick } = props;
  const { onSelectStop, onClose } = props;
  const later = response.journeys.slice(response.journeys.indexOf(journey) + 1);
  return (
    <>
      <PanelHeading
        title={`${durationOf(journey)} min`}
        subtitle={`Arrive ${formatTime(expected(lastRide(journey).alight))}`}
        onClose={onClose}
      />
      <Buses journey={journey} />
      <PredictionsWarning status={response.predictionsStatus} />
      <EarlyWarning board={journey.rides[0].board} />
      {reminder}
      <Itinerary
        key={journey.rides[0].tripId}
        journey={journey}
        trips={trips}
        isUnderWay={false}
        stops={stops}
        now={now}
        here={here}
        marker={null}
        others={later}
        onPick={onPick}
        onSelectStop={onSelectStop}
      />
    </>
  );
}
