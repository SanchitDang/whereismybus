import { useCallback } from 'react';

import { type Polled, usePolling } from '../../hooks/usePolling';
import { fetchJourneys } from '../../services/api';
import type { JourneysResponse } from '../../types/api';

const REFRESH_MS = 15_000;
/** After this long without an answer, the countdowns can't be trusted. */
const TOO_OLD_MS = 5 * 60_000;

/** `limit` of `null` leaves the number of journeys to the server. `withChoices`
 * asks for every stop that would do, for `fitJourneys` to choose from. */
export function useJourneys(
  from: string[],
  to: string[],
  now: number,
  limit: number | null = null,
  withChoices = false,
): Polled<JourneysResponse> {
  const load = useCallback(
    (signal: AbortSignal) => fetchJourneys(from, to, limit, withChoices, signal),
    [from, to, limit, withChoices],
  );
  const polled = usePolling(load, REFRESH_MS);
  const usable = polled.receivedAt !== null && now - polled.receivedAt < TOO_OLD_MS;
  return usable ? polled : { ...polled, data: null };
}
