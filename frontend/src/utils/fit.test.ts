import { expect, it } from 'vitest';

import { call, gymRide, homeRide, journeys } from '../test/fixtures';
import type { Call, Journey } from '../types/api';
import { fitJourneys } from './fit';

/** A call at a stop this far north of 43.5, in metres. */
const callAt = (id: string, north: number, clock: string): Call => {
  const made = call(id, id, clock);
  return { ...made, stop: { ...made.stop, latitude: 43.5 + north / 111_195 } };
};
const spot = (north: number) => ({ latitude: 43.5 + north / 111_195, longitude: -79.76 });

const direct = (tripId: string, board: Call[], alight: Call[]): Journey => {
  // The server's own pick: the last stop to get on, the first to get off.
  const [usualBoard, usualAlight] = [board.at(-1), alight[0]];
  if (!usualBoard || !usualAlight) throw new Error('Needs stops');
  return {
    transfer: 'none',
    rides: [
      homeRide({
        tripId,
        board: usualBoard,
        alight: usualAlight,
        boardChoices: board,
        alightChoices: alight,
      }),
    ],
  };
};
const stopsOf = ({ rides }: Journey) => [
  rides[0].board.stop.id,
  (rides[1] ?? rides[0]).alight.stop.id,
];

it('gets on and off at the nearest stops', () => {
  const journey = direct(
    't1',
    [callAt('near', 0, '12:00'), callAt('far', 700, '12:02')],
    [callAt('early', 3000, '12:10'), callAt('close', 3700, '12:12')],
  );
  const { journeys: fitted } = fitJourneys(journeys({ journeys: [journey] }), spot(50), spot(3650));
  expect(fitted.map(stopsOf)).toEqual([['near', 'close']]);
  // Saved rides should stay small.
  expect(JSON.stringify(fitted)).not.toContain('hoices');
});

it('walks a little further rather than ride all the way round', () => {
  const journey = direct(
    't1',
    [callAt('outbound', 0, '12:00'), callAt('inbound', 300, '12:35')],
    [callAt('end', 3000, '12:40')],
  );
  const { journeys: fitted } = fitJourneys(journeys({ journeys: [journey] }), spot(0), null);
  expect(fitted.map(stopsOf)).toEqual([['inbound', 'end']]);
});

it('leaves out a trip only if a later one is better with its walks', () => {
  const end = [callAt('end', 3000, '12:44')];
  const first = direct('t1', [callAt('door', 0, '12:18')], end);
  const second = direct('t2', [callAt('terminal', 790, '12:35')], end);
  const ids = (from: number) =>
    fitJourneys(journeys({ journeys: [first, second] }), spot(from), null).journeys.map(
      ({ rides }) => rides[0].tripId,
    );
  // From the door of the first stop, the later bus means a long walk.
  expect(ids(0)).toEqual(['t1', 't2']);
  expect(ids(790)).toEqual(['t2']);
});

it('works with a server that sends no choices', () => {
  const old: Journey = { transfer: 'stay_onboard', rides: [homeRide(), gymRide()] };
  const answer = journeys({ journeys: [old] });
  expect(fitJourneys(answer, spot(0), spot(0)).journeys.map(stopsOf)).toEqual([['4531', '2208']]);
  expect(fitJourneys(answer, null, null)).toBe(answer);
});
