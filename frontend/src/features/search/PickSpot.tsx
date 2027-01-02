import { useEffect, useRef } from 'react';

import { Icon } from '../../components/Icon';
import type { Place } from '../../types/ui';

interface Props {
  field: 'from' | 'to';
  /** The spot tapped last. */
  spot: Place | null;
  onUse: (spot: Place) => void;
  onCancel: () => void;
}

/** Floats over the map while someone chooses a spot on it. */
export function PickSpot({ field, spot, onUse, onCancel }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="pick-spot">
      <div>
        <h2 ref={heading} tabIndex={-1}>
          {field === 'from' ? 'Where do you start?' : 'Where are you going?'}
        </h2>
        <p role="status">{spot ? spot.detail : 'Tap a spot on the map.'}</p>
      </div>
      <div className="actions">
        <button
          type="button"
          className="button primary"
          disabled={!spot || spot.stopIds.length === 0}
          onClick={() => {
            if (spot) onUse(spot);
          }}
        >
          <Icon name="pin" />
          {field === 'from' ? 'Start here' : 'Go here'}
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}
