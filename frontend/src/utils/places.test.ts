import { expect, it } from 'vitest';

import { route } from '../test/fixtures';
import { placeHere, placeOf, searchPlaces, sideOf } from './places';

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
    detail: 'Near Rosehurst Dr',
    stopIds: ['4531'],
  });
  expect(placeHere({ latitude: 44, longitude: -79.76 }, stops).stopIds).toEqual([]);
});
