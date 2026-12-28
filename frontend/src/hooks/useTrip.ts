import { useCallback } from 'react';

import { fetchTrip } from '../services/api';
import type { TripResponse } from '../types/api';
import { type Polled, usePolling } from './usePolling';

/** One bus trip with its stops. `intervalMs` of `null` loads it once. */
export function useTrip(
  tripId: string | null,
  intervalMs: number | null,
): Polled<TripResponse | null> {
  const load = useCallback(
    async (signal: AbortSignal) => (tripId === null ? null : fetchTrip(tripId, signal)),
    [tripId],
  );
  const polled = usePolling(load, tripId === null ? null : intervalMs);
  // Ignore the previous trip's answer while the next one loads.
  return polled.data?.id === tripId ? polled : { ...polled, data: null };
}
