import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { NOON, call, gymRide, homeRide, journeys, route, trip } from '../../test/fixtures';
import type { Journey, JourneysResponse } from '../../types/api';
import type { Position } from '../../types/ui';
import { JourneyDetails, JourneyOptions } from './JourneyDetails';

afterEach(cleanup);

const nothing = () => undefined;
const stays: Journey = { transfer: 'stay_onboard', rides: [homeRide(), gymRide()] };

const details = (
  journey: Journey = stays,
  later: Journey[] = [],
  onPick = nothing,
  here: Position | null = null,
) =>
  render(
    <JourneyDetails
      response={journeys({ journeys: [journey, ...later] })}
      journey={journey}
      trips={[trip('t1', null), trip('t2', null)]}
      now={NOON}
      stops={route.stops}
      here={here}
      onPick={onPick}
      onSelectStop={nothing}
      onClose={nothing}
    />,
  ).container.textContent;

const options = (changes: Partial<JourneysResponse> = {}) =>
  render(<JourneyOptions response={journeys(changes)} now={NOON} onPick={nothing} />).container
    .textContent;

const board = (estimated: string) =>
  call('4531', 'Rosehurst Dr', '12:18', {
    estimatedTime: `2026-12-24T${estimated}-05:00`,
    estimateSource: 'miway',
    status: 'predicted',
  });

it('explains a journey on one bus through Meadowvale', () => {
  const shown = details();
  expect(shown).toContain('26 minArrive 12:44 p.m.');
  expect(shown).toContain('Rosehurst DrStop 4531, south-bound side');
  expect(shown).toContain(
    'Stay onboard at MeadowvaleLeaves at 12:35 p.m., after 5 min (scheduled)',
  );
  expect(shown).toContain('Canberra RdStop 2208');
  expect(shown).toContain('Scheduled, no live time');
});

it('never says to stay onboard when the bus changes', () => {
  const shown = details({ transfer: 'change_buses', rides: [homeRide(), gymRide()] });
  expect(shown).toContain('Change buses at Meadowvale');
  expect(shown).not.toMatch(/stay onboard|same bus/i);
});

it('shows one ride without a stop at Meadowvale', () => {
  const shown = details({ transfer: 'none', rides: [homeRide()] });
  expect(shown).toContain('Drop Off');
  expect(shown).not.toContain('at Meadowvale');
});

it('unfolds the stops in between', () => {
  expect(details()).not.toContain('Waterfall Cres');
  fireEvent.click(screen.getByRole('button', { name: 'Ride 2 stops (12 min)' }));
  expect(screen.getByRole('button', { name: 'Show Waterfall Cres, stop 4532' })).toBeDefined();
});

it('labels estimates and keeps the scheduled time beside them', () => {
  const rides: Journey['rides'] = [homeRide({ board: board('12:21:40') }), gymRide()];
  const late = details({ transfer: 'stay_onboard', rides });
  expect(late).toContain('12:21 p.m.');
  expect(late).toContain('3 min late, estimated. Scheduled 12:18 p.m.');
  expect(late).not.toContain('Leave sooner');
});

it('warns about an early bus', () => {
  const rides: Journey['rides'] = [homeRide({ board: board('12:16:10') }), gymRide()];
  expect(details({ transfer: 'stay_onboard', rides })).toContain(
    'This bus is running 2 min early. Leave sooner.',
  );
});

it('says when to leave, in minutes and by the clock', () => {
  // About 330 m north of the stop.
  const here = { latitude: 43.583, longitude: -79.76 };
  expect(details(stays, [], nothing, here)).toContain(
    'Walk about 6 min (330 m)Leave within 12 min (about 12:12 p.m.)',
  );
});

it('switches to a later departure', () => {
  const pick = vi.fn();
  const later = homeRide({ tripId: 't5', board: call('4531', 'Rosehurst Dr', '12:48') });
  const second: Journey = { transfer: 'change_buses', rides: [later, gymRide()] };
  details(stays, [second], pick);
  fireEvent.click(screen.getByRole('button', { name: 'Also in 48 min' }));
  fireEvent.click(screen.getByRole('button', { name: /12:48/ }));
  expect(pick).toHaveBeenCalledWith(second);
});

it('lists the options and cancelled buses', () => {
  const shown = options({ canceledDepartures: ['2026-12-24T12:05:00-05:00'] });
  expect(shown).toContain('The 12:05 p.m. bus is cancelled.');
  expect(shown).toContain('26min12:18 p.m. to 12:44 p.m.90W90ESame bus');
  expect(shown).toContain('In 18 min from Rosehurst Dr (scheduled)');
});

it('counts the walks at both ends, and says when a bus is out of reach', () => {
  // About 330 m and 1.1 km from the stops.
  const place = (label: string, latitude: number) => ({
    label,
    detail: '',
    stopIds: ['4531'],
    position: { latitude, longitude: -79.76 },
  });
  const list = (now: number) =>
    render(
      <JourneyOptions
        response={journeys()}
        now={now}
        ends={{ from: place('Start', 43.583), to: place('End', 43.59) }}
        onPick={nothing}
      />,
    ).container.textContent;
  const shown = list(NOON);
  expect(shown).toContain('51min12:12 p.m. to 1:03 p.m.');
  expect(shown).toContain('Walk 6 min to the stop, 19 min at the end');
  expect(shown).not.toContain('You may not make this bus');
  expect(list(NOON + 14 * 60_000)).toContain('You may not make this bus');
});

it('says when buses run again', () => {
  const shown = options({ journeys: [], serviceStatus: 'no_service' });
  expect(shown).toContain('No service from this stop today');
  expect(shown).toContain('The next trips are on Monday, December 28');
});
