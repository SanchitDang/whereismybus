import type { RouteStop, TripStop } from '../../types/api';
import { sideOf } from '../../utils/places';
import { expectedAt, isLeft, waitsAt } from '../../utils/ride';
import { formatTime } from '../../utils/time';

interface Props {
  tripStops: TripStop[];
  stops: RouteStop[];
  /** The stop the bus reaches next, marked in the list. */
  nextId: string | null;
  /** Notes such as "Get off here", by stop ID. */
  notes: ReadonlyMap<string, string>;
  /** Names the button's action to screen readers. */
  action: string;
  onSelect: (id: string) => void;
}

/** Every stop still to come, with its time and the side of the street. */
export function StopList({ tripStops, stops, nextId, notes, action, onSelect }: Props) {
  const passed = tripStops.filter((stop) => !isLeft(stop)).length;
  return (
    <>
      {passed > 0 && nextId !== null && (
        <p className="hint">
          {passed} earlier stop{passed === 1 ? '' : 's'} done
        </p>
      )}
      <ol className="stop-list">
        {tripStops.filter(isLeft).map((stop) => {
          const side = sideOf(stops.find((item) => item.id === stop.id));
          const note = notes.get(stop.id);
          return (
            <li key={stop.id} data-next={stop.id === nextId} data-noted={note !== undefined}>
              <button
                type="button"
                aria-label={`${action} ${stop.name}, stop ${stop.id}`}
                onClick={() => {
                  onSelect(stop.id);
                }}
              >
                <span className="stop-list-text">
                  {note && <span className="tag">{note}</span>}
                  <strong>{stop.name}</strong>
                  <span>
                    Stop {stop.id}
                    {side && `, ${side.toLowerCase()}`}
                  </span>
                </span>
                <span className="stop-list-time">
                  <time dateTime={expectedAt(stop)}>{formatTime(expectedAt(stop))}</time>
                  <small>
                    {waitsAt(stop) && 'Leaves, '}
                    {stop.estimatedTime === null ? 'scheduled' : 'estimated'}
                  </small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
