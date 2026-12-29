import { formatAge } from '../utils/time';
import { Icon } from './Icon';

interface Props {
  /** When the latest answer arrived, by this device's clock. */
  at: number | null;
  now: number;
  isLoading: boolean;
  onRefresh: () => void;
}

/** How old the times on screen are, with a way to get new ones at once. */
export const Updated = ({ at, now, isLoading, onRefresh }: Props) => (
  <p className="updated">
    <span>{at === null ? 'Loading' : `Updated ${formatAge((now - at) / 1000)}`}</span>
    <button type="button" data-loading={isLoading} onClick={onRefresh}>
      <Icon name="refresh" />
      Refresh
    </button>
  </p>
);
