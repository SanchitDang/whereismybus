import { useEffect } from 'react';

import { Loading } from '../../components/Loading';
import { Notice } from '../../components/Notice';
import { PanelHeading } from '../../components/PanelHeading';
import type { Journey, RouteStop, TripResponse } from '../../types/api';
import type { Place, Position } from '../../types/ui';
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
  /** Tells the map which journey is being looked at. */
  onShow: (journey: Journey | null) => void;
  onPick: (journey: Journey) => void;
  onSelectStop: (id: string) => void;
  onClose: () => void;
}

/** Give this a `key` of the places, so old times never show for new stops. */
export function JourneyView(props: Props) {
  const { from, to, now, stops, here, picked, trips, onShow, onPick, onSelectStop, onClose } =
    props;
  const { data, error, refresh } = useJourneys(from.stopIds, to.stopIds, now);
  const journey = data?.journeys.find((item) => item.rides[0].tripId === picked);
  const shown = journey ?? data?.journeys[0] ?? null;
  useEffect(() => {
    onShow(shown);
  }, [shown, onShow]);

  const problem = data && error && <p className="warning">Not updating. {error.message}</p>;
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
          onPick={onPick}
          onSelectStop={onSelectStop}
          onClose={onClose}
        />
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
          <JourneyOptions response={data} now={now} onPick={onPick} />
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
