import { MapLinks } from '../../components/MapLinks';
import { PanelHeading } from '../../components/PanelHeading';
import { StopSide } from '../../components/StopSide';
import type { RouteStop } from '../../types/api';
import { branchNames } from '../../utils/live';
import { Departures } from './Departures';

interface Props {
  stop: RouteStop;
  stops: RouteStop[];
  now: number;
  isFavourite: boolean;
  onToggleFavourite: () => void;
  /** Plan a trip that starts or ends here. */
  onFrom: () => void;
  onTo: () => void;
  onClose: () => void;
}

export function StopDetails(props: Props) {
  const { stop, stops, now, isFavourite, onToggleFavourite, onFrom, onTo, onClose } = props;
  const branches = stop.branches.map((branch) => branchNames[branch]).join(' and ');
  return (
    <section>
      <PanelHeading
        title={stop.name}
        subtitle={`${branches} branch${stop.branches.length > 1 ? 'es' : ''}`}
        onClose={onClose}
      />
      <StopSide stopId={stop.id} stops={stops} />
      <div className="actions">
        <button type="button" className="button primary" onClick={onTo}>
          Go here
        </button>
        <button type="button" className="button" onClick={onFrom}>
          Start from here
        </button>
      </div>
      <Departures stopId={stop.id} limit={6} now={now} />
      <div className="actions">
        <button
          type="button"
          className="button"
          aria-pressed={isFavourite}
          onClick={onToggleFavourite}
        >
          {isFavourite ? 'Remove from favourites' : 'Add to favourites'}
        </button>
      </div>
      <MapLinks place={stop} />
    </section>
  );
}
