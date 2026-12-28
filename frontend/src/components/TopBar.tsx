import type { ReactNode } from 'react';

import type { Polled } from '../hooks/usePolling';
import type { VehiclesResponse } from '../types/api';
import { formatTimeWithSeconds } from '../utils/time';
import { Icon } from './Icon';

interface Props {
  /** The planned trip, shown in place of the search prompt. */
  trip: { from: string; to: string } | null;
  live: Polled<VehiclesResponse>;
  /** Opens the search with this end ready to fill in. */
  onSearch: (field: 'from' | 'to') => void;
  onSwap: () => void;
  onSettings: () => void;
  onRefresh: () => void;
  /** Buttons after the live status. */
  children: ReactNode;
}

export function TopBar(props: Props) {
  const { trip, live, onSearch, onSwap, onSettings, onRefresh, children } = props;
  const { tone, text } = describe(live);
  if (trip) {
    return (
      <header className="top-bar">
        <h1 className="visually-hidden">Route 90, Terragar and Copenhagen</h1>
        <div className="trip-card-top">
          <span className="trip-rail" />
          <div>
            {(['from', 'to'] as const).map((field) => (
              <button
                key={field}
                type="button"
                aria-label={`Change ${field === 'from' ? 'start' : 'end'}, now ${trip[field]}`}
                onClick={() => {
                  onSearch(field);
                }}
              >
                {trip[field]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Swap start and end"
            onClick={onSwap}
          >
            <Icon name="swap" />
          </button>
        </div>
      </header>
    );
  }
  return (
    <header className="top-bar">
      <h1 className="visually-hidden">Route 90, Terragar and Copenhagen</h1>
      <div className="search-pill">
        <button
          type="button"
          className="search-open"
          onClick={() => {
            onSearch('to');
          }}
        >
          <Icon name="search" />
          <span>Where to?</span>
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
