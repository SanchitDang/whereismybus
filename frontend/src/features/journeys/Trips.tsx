import { Countdown } from '../../components/Countdown';
import type { SavedPlaces } from '../../services/savedPlaces';
import type { JourneysResponse } from '../../types/api';
import { expected } from './JourneyDetails';
import { useJourneys } from './useJourneys';

interface Props {
  places: SavedPlaces;
  now: number;
  onOpen: (from: 'home' | 'gym') => void;
}

/** The two countdowns that most visits are for. Give this a `key` of the
 * places, so old times never show for new stops. */
export function Trips({ places: { home, gym }, now, onOpen }: Props) {
  const directions = [
    { name: 'Home to Gym', from: 'home', trips: useJourneys(home, gym, now) },
    { name: 'Gym to Home', from: 'gym', trips: useJourneys(gym, home, now) },
  ] as const;
  return (
    <div className="trip-cards">
      {directions.map(({ name, from, trips }) => (
        <button
          key={name}
          type="button"
          className="trip-card"
          onClick={() => {
            onOpen(from);
          }}
        >
          <span>{name}</span>
          <NextBoarding response={trips.data} now={now} />
        </button>
      ))}
    </div>
  );
}

function NextBoarding({ response, now }: { response: JourneysResponse | null; now: number }) {
  const board = response?.journeys[0]?.rides[0].board;
  if (board) return <Countdown expected={expected(board)} status={board.status} now={now} />;
  return <span className="row-lead clock">{response ? 'No bus today' : '–'}</span>;
}
