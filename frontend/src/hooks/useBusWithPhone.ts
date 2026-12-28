import { useMemo, useState } from 'react';

import type { VehiclesResponse } from '../types/api';
import type { Fix } from '../types/ui';
import { type Sighting, busWithPhone } from '../utils/onboard';
import type { Polled } from './usePolling';

const KEEP = 12;

interface Seen {
  receivedAt: number | null;
  buses: ReadonlyMap<string, readonly Sighting[]>;
}

/** The bus this phone is travelling with, judged from both of their paths. */
export function useBusWithPhone(live: Polled<VehiclesResponse>, track: Fix[]): string | null {
  const { data, receivedAt } = live;
  const [seen, setSeen] = useState<Seen>({ receivedAt: null, buses: new Map() });

  // Each answer adds to the paths once, as React repeats this render right away.
  if (data && receivedAt !== null && receivedAt !== seen.receivedAt) {
    const buses = new Map<string, readonly Sighting[]>();
    for (const { id, ageSeconds, latitude, longitude } of data.vehicles) {
      const known = seen.buses.get(id) ?? [];
      // The age avoids comparing the server's clock with this one.
      const time = ageSeconds === null ? null : receivedAt - ageSeconds * 1000;
      const latest = known.at(-1);
      const isNew = time !== null && (!latest || time - latest.time > 5000);
      buses.set(id, isNew ? [...known.slice(1 - KEEP), { time, latitude, longitude }] : known);
    }
    setSeen({ receivedAt, buses });
  }

  const { buses } = seen;
  return useMemo(() => {
    const latest = track.at(-1);
    return latest ? busWithPhone(track, buses, latest.time) : null;
  }, [track, buses]);
}
