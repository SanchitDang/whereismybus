import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { Loading } from '../../components/Loading';
import { Notice } from '../../components/Notice';
import { PanelHeading } from '../../components/PanelHeading';
import { Updated } from '../../components/Updated';
import type { Journey, RouteStop, TripResponse } from '../../types/api';
import type { Place, Position } from '../../types/ui';
import { fitJourneys } from '../../utils/fit';
import { metersBetween, walkMinutes } from '../../utils/places';
import { JourneyDetails, JourneyOptions } from './JourneyDetails';
import { useJourneys } from './useJourneys';

interface Props {
  from: Place;
  to: Place;
  now: number;
  stops: RouteStop[];
  here: Position | null;
  /** The first trip of the journey being looked at, or `null` for the list. */
  picked: string | null;
  /** The trips of the journey shown on the map. */
  trips: (TripResponse | null)[];
  /** Shown with the journey being looked at. */
  reminder: ReactNode;
  /** Tells the map which journey is being looked at. */
  onShow: (journey: Journey | null) => void;
  onPick: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
  onClose: () => void;
}

/** What the server lists unless asked for more, and the most it allows. */
const USUAL_LIMIT = 3;
const MOST_JOURNEYS = 20;
/** Of journeys between places that aren't stops, some turn out not to be worth
 * it once the walks are known. */
const SPARE_LIMIT = 10;
/** A shorter walk than this is worth pointing out. */
const WALK_INSTEAD_MINUTES = 30;

/** Give this a `key` of the places, so old times never show for new stops. */
export function JourneyView(props: Props) {
  const { from, to, now, stops, here, picked, trips, reminder } = props;
  const { onShow, onPick, onSelectStop, onClose } = props;
  const [limit, setLimit] = useState<number | null>(null);
  const [start, end] = [from.position ?? null, to.position ?? null];
  const isFitted = start !== null || end !== null;
  const {
    data: answer,
    receivedAt,
    error,
    loading,
    refresh,
  } = useJourneys(
    from.stopIds,
    to.stopIds,
    now,
    limit ?? (isFitted ? SPARE_LIMIT : null),
    isFitted,
  );
  const data = useMemo(() => {
    if (!answer) return null;
    const { journeys, ...rest } = fitJourneys(answer, start, end);
    return { ...rest, journeys: limit === null ? journeys.slice(0, USUAL_LIMIT) : journeys };
  }, [answer, start, end, limit]);
  const ends = { from, to };
  const wholeWalk = start && end ? walkMinutes(metersBetween(start, end)) : null;
  const journey = data?.journeys.find((item) => item.rides[0].tripId === picked);
  const shown = journey ?? data?.journeys[0] ?? null;
  useEffect(() => {
    onShow(shown);
  }, [shown, onShow]);

  const problem = data && error && <p className="warning">Not updating. {error.message}</p>;
  const updated = <Updated at={receivedAt} now={now} isLoading={loading} onRefresh={refresh} />;
  if (data && journey) {
    return (
      <section>
        {problem}
        <JourneyDetails
          response={data}
          journey={journey}
          trips={trips}
          now={now}
          stops={stops}
          here={here}
          ends={ends}
          reminder={reminder}
          onPick={onPick}
          onSelectStop={onSelectStop}
          onClose={onClose}
        />
        {updated}
      </section>
    );
  }
  return (
    <section>
      <PanelHeading
        title="Next buses"
        subtitle={`${from.label} to ${to.label}`}
        onClose={onClose}
      />
      {problem}
      {data ? (
        <>
          {picked !== null && (
            <p className="warning">That bus has gone. These are the next ones.</p>
          )}
          {wholeWalk !== null && wholeWalk <= WALK_INSTEAD_MINUTES && (
            <p className="hint">You could also walk the whole way in about {wholeWalk} min.</p>
          )}
          <JourneyOptions
            response={data}
            now={now}
            ends={ends}
            onPick={onPick}
            onMore={
              limit === null && data.journeys.length >= USUAL_LIMIT
                ? () => {
                    setLimit(MOST_JOURNEYS);
                  }
                : undefined
            }
          />
          {updated}
        </>
      ) : error ? (
        <Notice title="Your trip didn't load" onRetry={refresh}>
          {error.message}
        </Notice>
      ) : (
        <Loading title="Finding your next bus" />
      )}
    </section>
  );
}
