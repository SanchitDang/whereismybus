import { useEffect } from 'react';

import { Loading } from '../../components/Loading';
import { Notice } from '../../components/Notice';
import type { Journey, RouteStop } from '../../types/api';
import type { Place, Position } from '../../types/ui';
import { JourneyDetails } from './JourneyDetails';
import { useJourneys } from './useJourneys';

interface Props {
  from: Place;
  to: Place;
  now: number;
  stops: RouteStop[];
  here: Position | null;
  /** Tells the map which journey is being looked at. */
  onShow: (journey: Journey | null) => void;
  onSelectBus: (id: string) => void;
  onSelectStop: (id: string) => void;
  onStart: (journey: Journey) => void;
}

/** Give this a `key` of the places, so old times never show for new stops. */
export function JourneyView({ from, to, onShow, ...rest }: Props) {
  const { data, error, refresh } = useJourneys(from.stopIds, to.stopIds, rest.now);
  const next = data?.journeys[0] ?? null;
  useEffect(() => {
    onShow(next);
  }, [next, onShow]);

  return (
    <section>
      <h2>
        {from.label} to {to.label}
      </h2>
      {data ? (
        <>
          {error && <p className="warning">Not updating. {error.message}</p>}
          <JourneyDetails response={data} {...rest} />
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
