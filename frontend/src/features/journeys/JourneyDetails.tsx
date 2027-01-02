import type { ReactNode } from 'react';

import { PanelHeading } from '../../components/PanelHeading';
import { NoDepartures, PredictionsWarning } from '../../components/ServiceNotices';
import type { Call, Journey, JourneysResponse, RouteStop, TripResponse } from '../../types/api';
import type { Ends, Position } from '../../types/ui';
import { walksOf } from '../../utils/fit';
import { formatTime, minutesLate, minutesUntil } from '../../utils/time';
import { Buses, Itinerary, expected, lastRide } from './Itinerary';

/** From door to door, as far as the ends are known. */
function spanOf(journey: Journey, ends: Ends | undefined) {
  const { before, after } = walksOf(journey, ends?.from ?? null, ends?.to ?? null);
  const [boards, alights] = [expected(journey.rides[0].board), expected(lastRide(journey).alight)];
  return {
    before,
    after,
    leaves: Date.parse(boards) - before * 60_000,
    arrives: Date.parse(alights) + after * 60_000,
    minutes: Math.max(1, before + minutesLate(boards, alights) + after),
  };
}

function walkText(before: number, after: number): string | null {
  const parts = [
    before > 0 ? `${before} min to the stop` : '',
    after > 0 ? `${after} min at the end` : '',
  ].filter(Boolean);
  return parts.length > 0 ? `Walk ${parts.join(', ')}` : null;
}

interface OptionsProps {
  response: JourneysResponse;
  now: number;
  ends?: Ends;
  onPick: (journey: Journey) => void;
  /** Set while there may be more to list. */
  onMore?: () => void;
}

/** The next journeys to choose from. */
export function JourneyOptions({ response, now, ends, onPick, onMore }: OptionsProps) {
  const { journeys, canceledDepartures, predictionsStatus } = response;
  return (
    <>
      {canceledDepartures.map((time) => (
        <p key={time} className="warning">
          {/* The server can't tell which stop would have been used. */}
          {ends?.from.position
            ? `A bus at about ${formatTime(time)} is cancelled.`
            : `The ${formatTime(time)} bus is cancelled.`}
        </p>
      ))}
      {journeys.length === 0 && <NoDepartures {...response} noun="trips" />}
      {journeys.length > 0 && <PredictionsWarning status={predictionsStatus} />}
      <ul className="options">
        {journeys.map((journey) => {
          const { board } = journey.rides[0];
          const minutes = minutesUntil(expected(board), now);
          const span = spanOf(journey, ends);
          const walks = walkText(span.before, span.after);
          return (
            <li key={journey.rides[0].tripId}>
              <button
                type="button"
                onClick={() => {
                  onPick(journey);
                }}
              >
                <span className="option-length">
                  {span.minutes}
                  <small>min</small>
                </span>
                <span className="option-text">
                  <strong>
                    {formatTime(span.leaves)} to {formatTime(span.arrives)}
                  </strong>
                  <Buses journey={journey} />
                  {walks && <span>{walks}</span>}
                  {minutes < span.before && <span className="late">You may not make this bus</span>}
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
  ends?: Ends;
  /** The reminder for this bus, or why there can be none. */
  reminder?: ReactNode;
  onPick: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
  onClose: () => void;
}

/** One journey, step by step. */
export function JourneyDetails(props: DetailsProps) {
  const { response, journey, trips, now, stops, here, ends, reminder, onPick } = props;
  const { onSelectStop, onClose } = props;
  const later = response.journeys.slice(response.journeys.indexOf(journey) + 1);
  const span = spanOf(journey, ends);
  // From anywhere but the phone, the walk starts at the place that was chosen.
  const start = ends?.from.here ? undefined : ends?.from;
  return (
    <>
      <PanelHeading
        title={`${span.minutes} min`}
        subtitle={`Arrive ${formatTime(span.arrives)}`}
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
        here={start?.position ?? here}
        hereLabel={start?.position && start.label}
        end={ends?.to ?? null}
        marker={null}
        others={later}
        onPick={onPick}
        onSelectStop={onSelectStop}
      />
    </>
  );
}
