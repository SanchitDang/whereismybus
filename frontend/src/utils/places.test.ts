import { expect, it } from 'vitest';

import { route } from '../test/fixtures';
import { placeAt, placeHere, placeOf, searchPlaces, separate, sideOf } from './places';

const { stops } = route;
const find = (id: string) => {
  const stop = stops.find((item) => item.id === id);
  if (!stop) throw new Error(`No stop ${id}`);
  return stop;
};

it('tells two facing stops apart by the way their buses go', () => {
  expect(sideOf(find('2208'))).toBe('Southeast-bound side');
  expect(sideOf(find('2281'))).toBe('Northwest-bound side');
  expect(sideOf(find('2244'))).toBeNull();
});

it('treats both sides of a street as one place', () => {
  expect(placeOf(find('2208'), stops)).toEqual({
    label: 'Canberra Rd',
    detail: 'Stops 2208 and 2281, both sides',
    stopIds: ['2208', '2281'],
  });
});

it('finds a place by part of its name or by its number, once', () => {
  expect(searchPlaces('canb', stops)).toHaveLength(1);
  expect(searchPlaces('2281', stops)[0]?.stopIds).toContain('2281');
  expect(searchPlaces('nowhere', stops)).toEqual([]);
});

it('uses only stops within a walk of the phone', () => {
  expect(placeHere({ latitude: 43.5702, longitude: -79.76 }, stops)).toMatchObject({
    detail: 'Nearest stop: Rosehurst Dr, 20 m',
    stopIds: ['4531'],
  });
  expect(placeHere({ latitude: 44, longitude: -79.76 }, stops).stopIds).toEqual([]);
});

const spot = (latitude: number) =>
  placeAt({ latitude, longitude: -79.76 }, `Spot ${latitude}`, '', stops);

it('looks further when no stop is close, but not for miles', () => {
  // 1.3 km from the nearest stop, and 2.4 km from the next.
  expect(spot(43.558).stopIds).toEqual(['4531']);
  expect(spot(43.54).stopIds).toEqual([]);
});

it('gives each stop to the closer of two places', () => {
  // Both are within a walk of both sides of Canberra Rd and of Copenhagen Rd.
  const [south, north] = [spot(43.594), spot(43.597)];
  const both = { from: south, to: north };
  expect(south.stopIds).toContain('2208');
  expect(north.stopIds).toContain('2274');
  const ends = separate(both, stops, '2244');
  expect(ends?.from.stopIds).toEqual(['2274']);
  expect(ends?.to.stopIds).toEqual(['2208', '2281']);
});

it('leaves a stop that was picked by name to its own end', () => {
  const canberra = placeOf(find('2208'), stops);
  const ends = separate({ from: spot(43.597), to: canberra }, stops, '2244');
  expect(ends?.to).toBe(canberra);
  expect(ends?.from.stopIds).not.toContain('2208');
});

it('knows when two places are too close for a bus', () => {
  // 220 m apart, with different stops nearby.
  expect(separate({ from: spot(43.594), to: spot(43.596) }, stops, '2244')).toBeNull();
  const canberra = placeOf(find('2208'), stops);
  expect(separate({ from: canberra, to: canberra }, stops, '2244')).toBeNull();
});

it('treats the platforms at Meadowvale as one place', () => {
  const dropOff = { ...find('2244'), id: '6002', latitude: 43.5801 };
  const ends = separate(
    { from: spot(43.5803), to: placeOf(find('2244'), stops) },
    [...stops, dropOff],
    '2244',
  );
  expect(ends).toBeNull();
});
