import { type ReactNode, useState } from 'react';

import { Icon } from '../../components/Icon';
import { RouteBadge } from '../../components/RouteBadge';
import { StopSide } from '../../components/StopSide';
import type { Call, Journey, Ride, RouteStop, TripResponse } from '../../types/api';
import type { Place, Position } from '../../types/ui';
import { walkingUrl } from '../../utils/googleMaps';
import { formatDistance, shortHeadsign } from '../../utils/live';
import { metersBetween, walkTo } from '../../utils/places';
import { arrivalCallAt, callAt, expectedAt } from '../../utils/ride';
import { formatTime, lateness, minutesLate, minutesUntil } from '../../utils/time';

export const expected = (call: Call) => call.estimatedTime ?? call.scheduledTime;

export const lastRide = (journey: Journey) => journey.rides[1] ?? journey.rides[0];

/** Where the traveller is on the line. */
export interface Marker {
  leg: number;
  stopId: string;
  /** At the stop, and not on the way to it. */
  isThere: boolean;
}

interface Props {
  journey: Journey;
  /** The trip of each ride, or `null` until it loads. */
  trips: (TripResponse | null)[];
  /** Whether the trips are kept up to date, and so know better than `journey`. */
  isUnderWay: boolean;
  stops: RouteStop[];
  now: number;
  /** Where the walk to the bus starts, if known and not yet on the bus. */
  here: Position | null;
  /** What to call that. */
  hereLabel?: string | undefined;
  /** Where the trip ends, if that is not a stop. */
  end?: Place | null;
  marker: Marker | null;
  /** Later journeys, to switch to. */
  others: Journey[];
  onPick: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
}

/** A journey from top to bottom, along a line in each bus's colour. */
export function Itinerary(props: Props) {
  const { journey, trips, isUnderWay, stops, now, here, marker, others } = props;
  const { hereLabel, end, onPick, onSelectStop } = props;
  const legs = journey.rides.map((ride, index) => {
    const trip = trips[index] ?? null;
    const find = (id: string) => trip?.stops.findIndex((stop) => stop.id === id) ?? -1;
    const [from, to] = [find(ride.board.stop.id), find(ride.alight.stop.id)];
    const [boardStop, alightStop] = [trip?.stops[from], trip?.stops[to]];
    return {
      ride,
      board: isUnderWay && boardStop ? callAt(boardStop) : ride.board,
      alight: isUnderWay && alightStop ? arrivalCallAt(alightStop) : ride.alight,
      between: from >= 0 && to > from ? (trip?.stops.slice(from + 1, to) ?? []) : null,
    };
  });
  const [first, second] = legs;
  const last = second ?? first;
  if (!first || !last) return null;
  const markerAt = (leg: number, id: string) =>
    marker?.leg === leg && marker.stopId === id ? <You isThere={marker.isThere} /> : null;

  return (
    <ol className="itinerary">
      {here && <Walk here={here} label={hereLabel} board={first.board} now={now} />}
      {legs.map(({ ride, board, alight, between }, leg) => (
        <li key={ride.tripId} className="leg" data-branch={ride.branch}>
          {leg === 0 ? (
            <div className="stop-row">
              {markerAt(leg, board.stop.id)}
              <span className="node" />
              <div>
                <StopButton name={board.stop.name} id={board.stop.id} onSelect={onSelectStop} />
                <StopSide stopId={board.stop.id} stops={stops} warn />
              </div>
              <time dateTime={expected(board)}>{formatTime(expected(board))}</time>
            </div>
          ) : (
            <Transfer journey={journey} arrives={expected(first.alight)} leaves={board}>
              {markerAt(leg, board.stop.id) ?? markerAt(0, first.alight.stop.id)}
            </Transfer>
          )}
          <div className="leg-body">
            <p className="leg-bus">
              <RouteBadge ride={ride} />
              <span>{shortHeadsign(ride.headsign).replace(/^\S+ /, '')}</span>
              {(leg === 0 || journey.transfer === 'change_buses') && (
                <Until call={board} now={now} />
              )}
            </p>
            <Timing call={board} />
            {leg === 0 && others.length > 0 && (
              <Others journeys={others} now={now} onPick={onPick} />
            )}
          </div>
          <Between
            count={between === null ? null : between.length + 1}
            minutes={Math.max(1, minutesLate(expected(board), expected(alight)))}
            startsOpen={marker?.leg === leg}
          >
            {between?.map((stop) => (
              <li key={stop.id} data-passed={stop.status === 'departed'}>
                {markerAt(leg, stop.id)}
                <span className="dot" />
                <button
                  type="button"
                  aria-label={`Show ${stop.name}, stop ${stop.id}`}
                  onClick={() => {
                    onSelectStop(stop.id);
                  }}
                >
                  {stop.name}
                </button>
                {stop.status !== 'departed' && (
                  <time dateTime={expectedAt(stop)}>{formatTime(expectedAt(stop))}</time>
                )}
              </li>
            ))}
          </Between>
        </li>
      ))}
      <li className="stop-row end" data-branch={last.ride.branch}>
        {markerAt(legs.length - 1, last.alight.stop.id)}
        <span className="node" />
        <div>
          <StopButton
            name={last.alight.stop.name}
            id={last.alight.stop.id}
            onSelect={onSelectStop}
          />
          <StopSide stopId={last.alight.stop.id} stops={stops} />
          <Timing call={last.alight} />
        </div>
        <time dateTime={expected(last.alight)}>{formatTime(expected(last.alight))}</time>
      </li>
      {end?.position && <LastWalk label={end.label} to={end.position} alight={last.alight} />}
    </ol>
  );
}

const You = ({ isThere }: { isThere: boolean }) => (
  <span className="you" data-there={isThere}>
    <Icon name="direction" turn={180} />
    <span className="visually-hidden">You are {isThere ? 'here' : 'just before this stop'}</span>
  </span>
);

interface StopButtonProps {
  name: string;
  id: string;
  onSelect: (id: string) => void;
}

const StopButton = ({ name, id, onSelect }: StopButtonProps) => (
  <button
    type="button"
    className="stop-name"
    onClick={() => {
      onSelect(id);
    }}
  >
    {name}
  </button>
);

interface WalkProps {
  here: Position;
  /** Missing when it is the phone that is there. */
  label: string | undefined;
  board: Call;
  now: number;
}

function Walk({ here, label, board, now }: WalkProps) {
  const meters = metersBetween(here, board.stop);
  const minutes = walkTo(here, board.stop);
  if (minutes === null) return null;
  const leaveAt = Date.parse(expected(board)) - minutes * 60_000;
  const spare = minutesUntil(expected(board), now) - minutes;
  return (
    <li className="walk">
      <span className="here-dot" />
      <strong>{label ?? 'Your location'}</strong>
      <Icon name="walk" />
      <span>
        Walk about {minutes} min ({formatDistance(meters)})
        {spare < 0 ? (
          <span className="late">You may not make this bus</span>
        ) : (
          <span className="live">
            {spare === 0 ? 'Leave now' : `Leave within ${spare} min (about ${formatTime(leaveAt)})`}
          </span>
        )}
      </span>
      <a
        className="round"
        href={walkingUrl(board.stop, label === undefined ? null : here)}
        target="_blank"
        rel="noreferrer"
        aria-label="Walking directions in Google Maps"
      >
        <Icon name="map" />
      </a>
    </li>
  );
}

interface LastWalkProps {
  label: string;
  to: Position;
  alight: Call;
}

/** From the last stop to where the trip really ends. */
function LastWalk({ label, to, alight }: LastWalkProps) {
  const minutes = walkTo(alight.stop, to);
  return (
    <li className="walk last">
      <span className="end-dot" />
      <span>
        {minutes === null
          ? 'Right by the stop'
          : `Walk about ${minutes} min (${formatDistance(metersBetween(alight.stop, to))})`}
      </span>
      <a
        className="round"
        href={walkingUrl(to, alight.stop)}
        target="_blank"
        rel="noreferrer"
        aria-label="Walking directions from the stop in Google Maps"
      >
        <Icon name="map" />
      </a>
      <Icon name="walk" />
      <strong>{label}</strong>
      {minutes !== null && (
        <span>Arrive about {formatTime(Date.parse(expected(alight)) + minutes * 60_000)}</span>
      )}
    </li>
  );
}

interface TransferProps {
  journey: Journey;
  arrives: string;
  leaves: Call;
  /** The traveller's marker, if they are here. */
  children: ReactNode;
}

function Transfer({ journey, arrives, leaves, children }: TransferProps) {
  const stay = journey.transfer === 'stay_onboard';
  const wait = Math.max(0, minutesLate(arrives, expected(leaves)));
  return (
    <div className="stop-row">
      {children}
      <span className="node" />
      <div>
        <strong className="transfer" data-stay={stay}>
          {stay ? 'Stay onboard at Meadowvale' : 'Change buses at Meadowvale'}
        </strong>
        <span className="muted">
          {wait === 0
            ? 'Leaves again right away'
            : `Leaves at ${formatTime(expected(leaves))}, after ${wait} min`}
          {leaves.estimatedTime === null && ' (scheduled)'}
        </span>
      </div>
      <time dateTime={arrives}>{formatTime(arrives)}</time>
    </div>
  );
}

function Until({ call, now }: { call: Call; now: number }) {
  if (call.status === 'departed') return null;
  const minutes = minutesUntil(expected(call), now);
  return (
    <strong className={call.estimatedTime === null ? undefined : 'live'}>
      {minutes < 1 ? 'Now' : `${minutes} min`}
    </strong>
  );
}

interface OthersProps {
  journeys: Journey[];
  now: number;
  onPick: (journey: Journey) => void;
}

function Others({ journeys, now, onPick }: OthersProps) {
  const [isOpen, setIsOpen] = useState(false);
  const times = journeys
    .slice(0, 2)
    .map((journey) => minutesUntil(expected(journey.rides[0].board), now));
  return (
    <>
      <Expander
        isOpen={isOpen}
        onToggle={() => {
          setIsOpen(!isOpen);
        }}
      >
        {isOpen ? 'Later departures' : `Also in ${times.join(' and ')} min`}
      </Expander>
      {isOpen && (
        <ul className="other-list">
          {journeys.map((journey) => {
            const [{ board, tripId, headsign }] = journey.rides;
            return (
              <li key={tripId}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(journey);
                  }}
                >
                  <span>{shortHeadsign(headsign)}</span>
                  <span className={board.estimatedTime === null ? undefined : 'live'}>
                    {formatTime(expected(board))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

interface BetweenProps {
  /** Stops ridden, or `null` until they are known. */
  count: number | null;
  minutes: number;
  startsOpen: boolean;
  children: ReactNode;
}

function Between({ count, minutes, startsOpen, children }: BetweenProps) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const isOpen = chosen ?? startsOpen;
  if (count === null) return <p className="leg-body muted">Ride for {minutes} min</p>;
  const title = `Ride ${count} stop${count === 1 ? '' : 's'} (${minutes} min)`;
  if (count === 1) return <p className="leg-body muted">{title}</p>;
  return (
    <>
      <div className="leg-body">
        <Expander
          isOpen={isOpen}
          onToggle={() => {
            setChosen(!isOpen);
          }}
        >
          {title}
        </Expander>
      </div>
      {isOpen && <ol className="between">{children}</ol>}
    </>
  );
}

interface ExpanderProps {
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
}

const Expander = ({ isOpen, onToggle, children }: ExpanderProps) => (
  <button type="button" className="expander" aria-expanded={isOpen} onClick={onToggle}>
    <Icon name="expand" turn={isOpen ? 180 : 0} />
    {children}
  </button>
);

/** Always says whether a time is an estimate, and what was scheduled. */
export function Timing({ call }: { call: Call }) {
  if (call.status === 'departed') return <span className="muted">The bus has left this stop</span>;
  if (call.estimatedTime === null) return <span className="muted">Scheduled, no live time</span>;
  const difference = lateness(call.scheduledTime, call.estimatedTime);
  const basis =
    call.estimateSource === 'position'
      ? "Estimated from the bus's position"
      : call.estimateSource === 'previous_trip'
        ? "Estimated from the bus's earlier trip"
        : 'Estimated';
  if (difference === null) {
    return (
      <span className="muted">
        <span className="live">On time</span>, {basis.toLowerCase()}
      </span>
    );
  }
  return (
    <span className="muted">
      <span className="late">{difference}</span>, {basis.toLowerCase()}. Scheduled{' '}
      {formatTime(call.scheduledTime)}
    </span>
  );
}

/** The buses in order, such as "90W then 90E". */
export function Buses({ journey }: { journey: Journey }) {
  const [first, second] = journey.rides as [Ride, Ride?];
  return (
    <span className="buses">
      <Icon name="bus" />
      <RouteBadge ride={first} />
      {second && (
        <>
          <Icon name="next" />
          <RouteBadge ride={second} />
          <span>{journey.transfer === 'stay_onboard' ? 'Same bus' : 'Change buses'}</span>
        </>
      )}
    </span>
  );
}
