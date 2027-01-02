import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { App } from './App';
import type { Position } from './types/ui';
import { NOON, departures, journeys, route, trip, vehicle, vehicles } from './test/fixtures';

// The map needs a real browser to draw. The map is checked by eye instead. This
// one has a single spot to tap, about 30 m from Rosehurst Dr.
vi.mock('./map/RouteMap', () => ({
  RouteMap: ({ onPickSpot }: { onPickSpot: ((spot: Position) => void) | null }) =>
    onPickSpot && (
      <button
        type="button"
        onClick={() => {
          onPickSpot({ latitude: 43.5703, longitude: -79.7601 });
        }}
      >
        Spot
      </button>
    ),
}));

/** About 330 m north of Canberra Rd, and a place too far from any stop. */
const addresses = {
  features: [
    {
      geometry: { coordinates: [-79.7602, 43.6031] },
      properties: { housenumber: '12', street: 'Example Way', city: 'Mississauga' },
    },
    {
      geometry: { coordinates: [-79.6, 43.5] },
      properties: { name: 'Example Hall', street: 'Far Rd', city: 'Mississauga' },
    },
  ],
};

let online: boolean;
let requests: string[];
let buses = [vehicle()];
let passed: number;

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  localStorage.clear();
  online = true;
  requests = [];
  passed = 1;
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  // jsdom has no scrolling.
  Element.prototype.scrollTo = () => undefined;
  buses = [vehicle(), vehicle({ id: '9', label: '2009', branch: 'terragar' })];
  vi.stubGlobal('fetch', (url: string) => {
    requests.push(url);
    if (!online) return Promise.reject(new TypeError('Failed to fetch'));
    const body = url.startsWith('https://photon')
      ? addresses
      : url.endsWith('/routes/90')
        ? route
        : url.endsWith('/vehicles')
          ? vehicles(buses)
          : url.includes('/departures')
            ? departures()
            : url.includes('/journeys')
              ? journeys()
              : url.endsWith('/t1')
                ? trip('t1', passed)
                : trip('t2', null);
    return Promise.resolve(Response.json(body));
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const page = () => document.body.textContent;
const vehicleRequests = () => requests.filter((url) => url.endsWith('/vehicles')).length;

async function open() {
  render(<App />);
  await pass(0);
  await pass(0);
}

it('shows live buses and the next departures from Meadowvale', async () => {
  await open();
  expect(page()).toContain('2458');
  expect(page()).toContain('Moving at 42 km/h, near Copenhagen Rd');
  expect(page()).toContain('Scheduled 12:10 p.m.');
  expect(screen.getByRole('status').textContent).toBe('Live');
});

it('filters buses by branch', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Terragar' }));
  expect(page()).toContain('2009');
  expect(page()).not.toContain('2458');
});

const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (label: string, value: string) => {
  const input = screen.getByRole('textbox', { name: label });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

it('says at which of two facing stops a bus arrives', async () => {
  await open();
  press(/2458/);
  expect(screen.getByRole('heading', { name: 'Bus 2458' })).toBe(document.activeElement);
  await pass(0);
  expect(page()).toContain('Next stopRosehurst DrStop 4531, south-bound side');
  expect(page()).toContain('In 18 min, estimated 12:18 p.m.');
  expect(page()).toContain('Stay onboard for 90E Copenhagen');
});

it('finds a trip between two searched stops, then follows the ride', async () => {
  await open();
  press('Where to?');
  type('To', 'canberra');
  type('From', 'rosehurst');
  await pass(0);
  expect(page()).toContain('Next busesRosehurst Dr to Canberra Rd');
  expect(requests).toContain('/api/v1/journeys?from=4531&to=2208,2281');

  press(/12:18 p.m. to 12:44 p.m./);
  press('Start');
  await pass(0);
  expect(page()).toContain('Bus in 18 min');
  expect(page()).toContain('Your stop is its next one');

  passed = 2;
  await pass(15);
  expect(page()).toContain('The bus has left your stop');
  press("Yes, I'm on it");
  expect(page()).toContain('4 stops left');
  expect(page()).toContain('Next stopWaterfall Cres');

  // A phone may close the app during the ride.
  cleanup();
  await open();
  expect(page()).toContain('4 stops left');
  press('Show Waterfall Cres, stop 4532');
  press(/Your trip to Canberra Rd/);
  expect(page()).toContain('4 stops left');
  press('End');
  expect(page()).not.toContain('stops left');
});

it('plans from a spot on the map to an address, without telling the server where', async () => {
  await open();
  press('Where to?');
  fireEvent.change(screen.getByRole('textbox', { name: 'To' }), { target: { value: '12 exam' } });
  expect(requests.join()).not.toContain('photon');
  await pass(1);
  expect(requests.filter((url) => url.includes('photon'))).toHaveLength(1);
  expect(screen.getByRole('button', { name: /Example Hall/ })).toHaveProperty('disabled', true);
  expect(page()).toContain('No Route 90 stop within 2.5 km');
  press(/12 Example Way/);

  press(/Choose on the map/);
  expect(screen.getByRole('button', { name: 'Start here' })).toHaveProperty('disabled', true);
  press('Spot');
  expect(page()).toContain('Nearest stop: Rosehurst Dr, 30 m');
  press('Start here');
  await pass(0);

  expect(page()).toContain('Spot on the map to 12 Example Way');
  const ours = requests.filter((url) => !url.includes('photon')).join();
  expect(ours).toContain('/api/v1/journeys?from=4531&to=2281,2208');
  expect(ours).not.toMatch(/43\.|79\.|example/i);

  press(/to 12:/);
  await pass(0);
  expect(page()).toContain('12 Example Way');
  press('Start');
  await pass(0);
  press("I'm on the bus");
  // The ride still leads to the address after the app was closed.
  cleanup();
  await open();
  expect(page()).toContain('12 Example Way');

  // It can be picked again without another search.
  press('End');
  press('Where to?');
  expect(screen.getByRole('button', { name: /12 Example Way/ })).toBeDefined();
});

it('still finds stops when the address search is down', async () => {
  await open();
  const working = fetch;
  vi.stubGlobal('fetch', (url: string) =>
    url.startsWith('https://photon') ? Promise.reject(new TypeError('Failed')) : working(url),
  );
  press('Where to?');
  fireEvent.change(screen.getByRole('textbox', { name: 'To' }), { target: { value: 'canberra' } });
  await pass(1);
  expect(page()).toContain("Address search isn't working right now.");
  expect(screen.getByRole('button', { name: /^Canberra Rd/ })).toBeDefined();
});

it('counts stops for someone who is already on a bus', async () => {
  await open();
  press(/2458/);
  await pass(0);
  press("I'm on this bus");
  press('Get off at Drop Off, stop 6002');
  await pass(0);
  expect(page()).toContain('3 stops left');
});

it('never sends the location anywhere', async () => {
  const watchPosition = vi.fn((onFix: (fix: unknown) => void) => {
    onFix({
      coords: { latitude: 43.5702, longitude: -79.7612, accuracy: 5 },
      timestamp: Date.now(),
    });
    return 1;
  });
  vi.stubGlobal(
    'navigator',
    Object.assign(Object.create(navigator), {
      geolocation: { watchPosition, clearWatch: () => undefined },
    }),
  );
  await open();
  expect(watchPosition).not.toHaveBeenCalled();
  press('Show my location');
  press('Where to?');
  type('To', 'canberra');
  await pass(0);
  expect(page()).toContain('Your location to Canberra Rd');
  expect(requests).toContain('/api/v1/journeys?from=4531&to=2208,2281&limit=10&choices=true');
  expect(requests.join()).not.toMatch(/43\.57|79\.76/);
});

it('keeps the chosen colours', async () => {
  await open();
  expect(document.documentElement.dataset.theme).toBe('light');
  press('Settings');
  press('Dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  cleanup();
  await open();
  expect(document.documentElement.dataset.theme).toBe('dark');
});

it('says so when a selected bus stops reporting', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: /2458/ }));
  buses = [];
  await pass(15);
  expect(page()).toContain('This bus is no longer reporting');
});

it('says so when no bus is reporting', async () => {
  buses = [];
  await open();
  expect(page()).toContain('No buses are reporting right now');
});

it('stops calling buses live after the connection is lost', async () => {
  await open();
  online = false;
  await pass(100);
  expect(screen.getByRole('status').textContent).toBe('Live buses unavailable');
  expect(page()).toContain('Last known position');
  expect(page()).not.toContain('km/h');
  await pass(250);
  expect(page()).not.toContain('2458');
  expect(page()).toContain("Live buses didn't load");

  online = true;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
  await pass(0);
  expect(page()).toContain('2458');
});

it('pauses in the background and catches up on return', async () => {
  await open();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  const before = vehicleRequests();
  await pass(120);
  expect(vehicleRequests()).toBe(before);

  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0);
  expect(vehicleRequests()).toBe(before + 1);
});

const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });

it('sets up both trips on first launch, and keeps them on this device', async () => {
  await open();
  press('Choose stops');
  choose('Home stop', '4531');
  fireEvent.click(screen.getByRole('button', { name: 'Save stops' }));
  expect(screen.getByRole('alert').textContent).toBe('Choose a stop for both places.');

  // The stop across the street comes along unless it is unticked.
  choose('Gym stop', '2208');
  expect(screen.getByRole('checkbox', { name: /2281/ })).toHaveProperty('checked', true);
  fireEvent.click(screen.getByRole('button', { name: 'Save stops' }));
  await pass(0);

  expect(screen.getByRole('button', { name: /Home to Gym/ }).textContent).toContain('18 min');
  const asked = requests.filter((url) => url.includes('/journeys'));
  expect(asked).toEqual([
    '/api/v1/journeys?from=4531&to=2208,2281',
    '/api/v1/journeys?from=2208,2281&to=4531',
  ]);
  // Only stop IDs leave the device, never what they mean to someone.
  expect(asked.join()).not.toMatch(/home|gym/i);

  cleanup();
  await open();
  press(/Gym to Home/);
  await pass(0);
  expect(page()).toContain('Same bus');
});

it('adds and removes a favourite stop', async () => {
  await open();
  press('Where to?');
  press('Departures from Copenhagen Rd');
  fireEvent.click(screen.getByRole('button', { name: 'Add to favourites' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(page()).toContain('Favourite stops');

  fireEvent.click(screen.getByRole('button', { name: 'Copenhagen Rd' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove from favourites' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(page()).not.toContain('Favourite stops');
});

it('advises installing first only in an iPhone browser tab', async () => {
  await open();
  expect(page()).not.toContain('Add to Home Screen');
  cleanup();

  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { standalone: false }));
  await open();
  expect(page()).toContain('Add to Home Screen');
});
