import type { ReactNode } from 'react';

import type { Polled } from '../hooks/usePolling';
import type { VehiclesResponse } from '../types/api';
import { formatTimeWithSeconds } from '../utils/time';
import { Icon } from './Icon';

interface Props {
  /** The planned trip, shown in place of the search prompt. */
  trip: { from: string; to: string } | null;
  live: Polled<VehiclesResponse>;
  onSearch: () => void;
  onBack: () => void;
  onSettings: () => void;
  onRefresh: () => void;
  /** Buttons after the live status. */
  children: ReactNode;
}

export function TopBar(props: Props) {
  const { trip, live, onSearch, onBack, onSettings, onRefresh, children } = props;
  const { tone, text } = describe(live);
  return (
    <header className="top-bar">
      <h1 className="visually-hidden">Route 90, Terragar and Copenhagen</h1>
      <div className="search-pill">
        {trip && (
          <button type="button" className="icon-button" aria-label="Back" onClick={onBack}>
            <Icon name="back" />
          </button>
        )}
        <button type="button" className="search-open" onClick={onSearch}>
          {trip ? (
            <span className="search-trip">
              <span>{trip.from}</span>
              <span>{trip.to}</span>
            </span>
          ) : (
            <>
              <Icon name="search" />
              <span>Where to?</span>
            </>
          )}
        </button>
        <button type="button" className="icon-button" aria-label="Settings" onClick={onSettings}>
          <Icon name="menu" />
        </button>
      </div>
      <div className="chips">
        <div className="chip status">
          <span className="feed-status" data-tone={tone} role="status">
            {text}
          </span>
          <button
            type="button"
            aria-label="Refresh now"
            title={
              live.receivedAt === null
                ? undefined
                : `Checked at ${formatTimeWithSeconds(live.receivedAt)}`
            }
            data-loading={live.loading}
            onClick={onRefresh}
          >
            <Icon name="refresh" />
          </button>
        </div>
        {children}
      </div>
    </header>
  );
}

function describe({ data, error }: Polled<VehiclesResponse>) {
  if (error) return { tone: 'bad', text: 'Live buses unavailable' };
  if (!data) return { tone: 'waiting', text: 'Connecting' };
  if (data.feedStatus !== 'ok') return { tone: 'late', text: 'Live data is delayed' };
  return { tone: 'good', text: 'Live' };
}
