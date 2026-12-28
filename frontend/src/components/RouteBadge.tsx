import type { Ride } from '../types/api';
import { shortHeadsign } from '../utils/live';

/** The route as on the front of the bus, such as "90W", in its branch's colour. */
export const RouteBadge = ({ ride }: { ride: Pick<Ride, 'branch' | 'headsign'> }) => (
  <span className="badge" data-branch={ride.branch}>
    {shortHeadsign(ride.headsign).split(' ')[0]}
  </span>
);
