import type { ReactNode } from 'react';

import { Countdown } from '../../components/Countdown';
import { StopSide } from '../../components/StopSide';
import { NoDepartures, PredictionsWarning } from '../../components/ServiceNotices';
import type { Branch, Call, Journey, JourneysResponse, Ride, RouteStop } from '../../types/api';
import type { Position } from '../../types/ui';
import { busNumber, shortHeadsign } from '../../utils/live';
import { metersBetween, walkMinutes } from '../../utils/places';
import { formatTime, lateness, minutesLate, minutesUntil } from '../../utils/time';

interface Props {
  response: JourneysResponse;
  now: number;
  stops: RouteStop[];
  /** Where this phone is, if known, to compare the walk with the wait. */
  here: Position | null;
  onSelectBus: (id: string) => void;
  onSelectStop: (id: string) => void;
  onStart: (journey: Journey) => void;
}

export const expected = (call: Call) => call.estimatedTime ?? call.scheduledTime;

export const lastRide = (journey: Journey) => journey.rides[1] ?? journey.rides[0];

/** The next journey step by step, then the ones after it. */
export function JourneyDetails(props: Props) {
  const { response, now, stops, here, onSelectBus, onSelectStop, onStart } = props;
  const { journeys, canceledDepartures, predictionsStatus } = response;
  const [next, ...later] = journeys;
  return (
    <>
      {canceledDepartures.map((time) => (
        <p key={time} className="warning">
          The {formatTime(time)} bus is cancelled.
        </p>
      ))}
      {next ? (
        <>
          <PredictionsWarning status={predictionsStatus} />
          <EarlyWarning board={next.rides[0].board} />
          {here && <Walk board={next.rides[0].board} here={here} now={now} />}
          <button
            type="button"
            className="button primary wide"
            onClick={() => {
              onStart(next);
            }}
          >
            Start this trip
          </button>
          <Timeline
            journey={next}
            stops={stops}
            onSelectBus={onSelectBus}
            onSelectStop={onSelectStop}
          />
        </>
      ) : (
        <NoDepartures {...response} noun="trips" />
      )}
      {later.length > 0 && (
        <>
          <h3>After that</h3>
          <ul className="rows">
            {later.map((journey) => (
              <LaterJourney
                key={journey.rides[0].tripId}
                journey={journey}
                now={now}
                onStart={onStart}
              />
            ))}
          </ul>
        </>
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

/** Beyond this, someone is surely not walking to the stop. */
const LONGEST_WALK_METERS = 2500;

function Walk({ board, here, now }: { board: Call; here: Position; now: number }) {
  const meters = metersBetween(here, board.stop);
  if (meters > LONGEST_WALK_METERS) return null;
  if (meters < 40) return <p className="hint">You are at this stop.</p>;
  const walk = walkMinutes(meters);
  const spare = minutesUntil(expected(board), now) - walk;
  return spare < 0 ? (
    <p className="warning">The stop is about {walk} min away on foot. You may not make this bus.</p>
  ) : (
    <p className="hint">
      About {walk} min on foot. Leave {spare === 0 ? 'now' : `within ${spare} min`}.
    </p>
  );
}

interface TimelineProps {
  journey: Journey;
  stops: RouteStop[];
  onSelectBus: (id: string) => void;
  onSelectStop: (id: string) => void;
}

export function Timeline({ journey, stops, onSelectBus, onSelectStop }: TimelineProps) {
  const first = journey.rides[0];
  const last = lastRide(journey);
  return (
    <ol className="timeline">
      <Step branch={first.branch} time={expected(first.board)}>
        <StopButton action="Get on at" call={first.board} onSelect={onSelectStop} />
        <StopSide stopId={first.board.stop.id} stops={stops} warn />
        <Timing call={first.board} />
        <RideLine ride={first} onSelectBus={onSelectBus} />
      </Step>
      {journey.transfer !== 'none' && <Meadowvale journey={journey} onSelectBus={onSelectBus} />}
      <Step time={expected(last.alight)}>
        <StopButton action="Get off at" call={last.alight} onSelect={onSelectStop} />
        <StopSide stopId={last.alight.stop.id} stops={stops} />
        <Timing call={last.alight} />
      </Step>
    </ol>
  );
}

interface StepProps {
  /** Colours the line down to the next step. The last step has none. */
  branch?: Branch;
  time: string;
  children: ReactNode;
}

function Step({ branch, time, children }: StepProps) {
  return (
    <li data-branch={branch}>
      <time dateTime={time}>{formatTime(time)}</time>
      <div className="step-text">{children}</div>
    </li>
  );
}

interface StopButtonProps {
  action: string;
  call: Call;
  onSelect: (id: string) => void;
}

function StopButton({ action, call, onSelect }: StopButtonProps) {
  return (
    <button
      type="button"
      className="link"
      onClick={() => {
        onSelect(call.stop.id);
      }}
    >
      {action} {call.stop.name}
    </button>
  );
}

function RideLine({ ride, onSelectBus }: { ride: Ride; onSelectBus: (id: string) => void }) {
  const { vehicle } = ride;
  return (
    <>
      <span className="headsign">{shortHeadsign(ride.headsign)}</span>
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
    </>
  );
}

function Meadowvale({
  journey,
  onSelectBus,
}: {
  journey: Extract<Journey, { rides: [Ride, Ride] }>;
  onSelectBus: (id: string) => void;
}) {
  const [first, second] = journey.rides;
  const arrives = expected(first.alight);
  const leaves = expected(second.board);
  const wait = Math.max(0, minutesLate(arrives, leaves));
  const stay = journey.transfer === 'stay_onboard';
  return (
    <Step branch={second.branch} time={arrives}>
      <strong className="transfer" data-stay={stay}>
        {stay ? 'Stay onboard at Meadowvale' : 'Change buses at Meadowvale'}
      </strong>
      <span>
        <span className="headsign" data-branch={first.branch}>
          {shortHeadsign(first.headsign)}
        </span>
        {stay ? ' becomes ' : ', then take '}
        <span className="headsign">{shortHeadsign(second.headsign)}</span>
      </span>
      <Timing call={first.alight} />
      <span>
        {wait === 0
          ? 'Leaves again right away'
          : `Leaves at ${formatTime(leaves)}, after ${wait} min`}
        {second.board.estimatedTime === null && ' (scheduled)'}
      </span>
      {!stay && second.vehicle && (
        <button
          type="button"
          className="button"
          onClick={() => {
            if (second.vehicle) onSelectBus(second.vehicle.id);
          }}
        >
          Show bus {busNumber(second.vehicle)}
        </button>
      )}
    </Step>
  );
}

/** Always says whether a time is an estimate, and what was scheduled. */
export function Timing({ call }: { call: Call }) {
  if (call.estimatedTime === null) return <span>Scheduled, no live time</span>;
  const difference = lateness(call.scheduledTime, call.estimatedTime);
  const basis =
    call.estimateSource === 'position'
      ? "Estimated from the bus's position"
      : call.estimateSource === 'previous_trip'
        ? "Estimated from the bus's earlier trip"
        : 'Estimated';
  if (difference === null) return <span>{basis}, on time</span>;
  return (
    <span>
      {basis}, scheduled {formatTime(call.scheduledTime)},{' '}
      <span className="late">{difference}</span>
    </span>
  );
}

const transferNames = {
  none: 'One bus, no stop at Meadowvale',
  stay_onboard: 'Stay onboard at Meadowvale',
  change_buses: 'Change buses at Meadowvale',
};

interface LaterProps {
  journey: Journey;
  now: number;
  onStart: (journey: Journey) => void;
}

function LaterJourney({ journey, now, onStart }: LaterProps) {
  const { board, alight } = { ...journey.rides[0], alight: lastRide(journey).alight };
  const difference =
    board.estimatedTime === null ? null : lateness(board.scheduledTime, board.estimatedTime);
  return (
    <li className="row" data-branch={journey.rides[0].branch}>
      <Countdown expected={expected(board)} status={board.status} now={now} />
      <span className="row-text">
        <strong>
          {formatTime(expected(board))} to {formatTime(expected(alight))}
        </strong>
        <span>{transferNames[journey.transfer]}</span>
        <span>
          {board.estimatedTime === null
            ? 'Scheduled, no live time'
            : difference === null
              ? 'Estimated, on time'
              : `Estimated, scheduled ${formatTime(board.scheduledTime)}`}
        </span>
        {difference !== null && <span className="late">{difference}</span>}
      </span>
      <button
        type="button"
        className="button"
        aria-label={`Start the ${formatTime(expected(board))} trip`}
        onClick={() => {
          onStart(journey);
        }}
      >
        Start
      </button>
    </li>
  );
}
