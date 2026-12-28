import { useEffect, useRef } from 'react';

import { Icon } from './Icon';

interface Props {
  title: string;
  subtitle: string;
  onClose: () => void;
}

export function PanelHeading({ title, subtitle, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Tells screen readers that the panel changed after a tap on the map.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="panel-heading">
      <div>
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <p>{subtitle}</p>
      </div>
      <button type="button" className="round" aria-label="Close" onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
  );
}
