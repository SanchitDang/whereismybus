/**
 * Finds addresses and places by name with Photon, a free search of
 * OpenStreetMap. It receives the text someone types and nothing else: not this
 * phone's location, nor which result was chosen.
 */

import type { Position } from '../types/ui';
import { ApiError } from './api';

export interface Address extends Position {
  label: string;
  detail: string;
}

const SEARCH_URL = 'https://photon.komoot.io/api/';
/** Mississauga: west, south, east, north. */
const AREA = '-79.85,43.47,-79.52,43.74';
/** Meadowvale Town Centre, near which results are listed first. It is the same
 * for everyone, so it gives nobody's location away. */
const MIDDLE = { lat: '43.5865', lon: '-79.7705' };
const TIMEOUT_MS = 10_000;
const MOST_RESULTS = 6;

interface Feature {
  geometry: { coordinates: [longitude: number, latitude: number] };
  properties: Partial<
    Record<'name' | 'housenumber' | 'street' | 'district' | 'city' | 'postcode', string>
  >;
}

export async function searchAddresses(text: string, signal: AbortSignal): Promise<Address[]> {
  const query = new URLSearchParams({
    q: text,
    bbox: AREA,
    ...MIDDLE,
    lang: 'en',
    limit: '10',
    // Our own list of stops is better: it knows which ones Route 90 serves.
    osm_tag: '!highway:bus_stop',
  });
  let features: Feature[];
  try {
    const response = await fetch(`${SEARCH_URL}?${query.toString()}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error(`Status ${response.status}`);
    ({ features } = (await response.json()) as { features: Feature[] });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError('ADDRESSES', "Address search isn't working right now.");
  }

  const found = new Map<string, Address>();
  for (const { geometry, properties } of features) {
    const { name, housenumber, street, district, city, postcode } = properties;
    const address = [housenumber, street].filter(Boolean).join(' ');
    const label = name ?? address;
    if (label === '') continue;
    const detail = [
      name === undefined || name === address ? '' : address,
      city ?? district,
      postcode,
    ]
      .filter(Boolean)
      .join(', ');
    const [longitude, latitude] = geometry.coordinates;
    // One building can be listed several times.
    const key = `${label}, ${detail}`;
    if (!found.has(key)) found.set(key, { label, detail, latitude, longitude });
  }
  return [...found.values()].slice(0, MOST_RESULTS);
}
