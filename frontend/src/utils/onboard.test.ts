import { expect, it } from 'vitest';

import type { Fix } from '../types/ui';
import { type Sighting, busWithPhone, positionAt } from './onboard';

const NOW = 1_000_000;
/** Metres north of a fixed point. */
const at = (secondsAgo: number, meters: number): Sighting => ({
  time: NOW - secondsAgo * 1000,
  latitude: 43.58 + meters / 111_195,
  longitude: -79.76,
});
/** A phone moving at 10 m/s, read every ten seconds. */
const track = (speed = 10): Fix[] =>
  Array.from({ length: 13 }, (_, index) => {
    const ago = 120 - index * 10;
    return { ...at(ago, -ago * speed), accuracy: 10 };
  });
const buses = (...sightings: Sighting[]) => new Map([['b', sightings]]);

it('works out where the phone was between two readings', () => {
  const fix = positionAt(track(), NOW - 45_000);
  expect(fix?.latitude).toBeCloseTo(at(0, -450).latitude, 6);
  expect(positionAt(track(), NOW + 1)).toBeNull();
});

it('recognises the bus although its reports are old', () => {
  // The bus reported 30 seconds ago, so it is now 300 m further on.
  expect(busWithPhone(track(), buses(at(80, -800), at(30, -300)), NOW)).toBe('b');
});

it('ignores a bus that passes someone standing at a stop', () => {
  expect(busWithPhone(track(0), buses(at(80, -20), at(30, 20)), NOW)).toBeNull();
});

it('ignores a bus seen beside the phone only once', () => {
  expect(busWithPhone(track(), buses(at(80, 500), at(30, -300)), NOW)).toBeNull();
});

it('ignores a bus ahead on the same road', () => {
  expect(busWithPhone(track(), buses(at(80, -600), at(30, -100)), NOW)).toBeNull();
});
