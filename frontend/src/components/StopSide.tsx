import type { RouteStop } from '../types/api';
import { sideOf, stopsBeside } from '../utils/places';
import { Icon } from './Icon';

interface Props {
  stopId: string;
  stops: RouteStop[];
  /** Names the stop across the street too, for someone who could mix them up. */
  warn?: boolean;
}

/** Which of two facing stops to stand at. The number is on the stop's sign. */
export function StopSide({ stopId, stops, warn = false }: Props) {
  const stop = stops.find((item) => item.id === stopId);
  const side = sideOf(stop);
  const others = warn && stop && side !== null ? stopsBeside(stop, stops) : [];
  return (
    <span className="stop-side">
      {side !== null && stop?.heading != null && <Icon name="direction" turn={stop.heading} />}
      <span>
        <strong>Stop {stopId}</strong>
        {side && `, ${side.toLowerCase()}`}
        {others.length > 0 && ` (not ${others.map((other) => other.id).join(' or ')})`}
      </span>
    </span>
  );
}
