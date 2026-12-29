import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { App } from '../../App';
import { NOON, departures, journeys, route, trip, vehicles } from '../../test/fixtures';

vi.mock('../../map/RouteMap', () => ({ RouteMap: () => null }));

interface Sent {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
}

/** What the server was asked to follow or forget. */
let sent: Sent[];
let serverKey: string;
let trips: number;
let answer: NotificationPermission;
let subscribe: ReturnType<typeof vi.fn>;

/** A browser that can receive alerts. The real one needs a push service. */
function allowAlerts() {
  let current: object | null = null;
  subscribe = vi.fn(({ applicationServerKey }: { applicationServerKey: string }) => {
    current = {
      endpoint: `https://web.push.apple.com/${applicationServerKey}`,
      unsubscribe: () => {
        current = null;
        return Promise.resolve(true);
      },
    };
    return Promise.resolve(current);
  });
  const worker = Object.assign(new EventTarget(), {
    ready: Promise.resolve({
      pushManager: { getSubscription: () => Promise.resolve(current), subscribe },
    }),
  });
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker: worker }));
  vi.stubGlobal('PushManager', vi.fn());
  const notification = {
    permission: 'default' as NotificationPermission,
    requestPermission: () => {
      notification.permission = answer;
      return Promise.resolve(answer);
    },
  };
  vi.stubGlobal('Notification', notification);
  return worker;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
  localStorage.clear();
  sent = [];
  serverKey = 'key-1';
  trips = 0;
  answer = 'granted';
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  Element.prototype.scrollTo = () => undefined;
  vi.stubGlobal('fetch', (url: string, { method = 'GET', body }: RequestInit) => {
    if (url.endsWith('/alerts/key')) return Promise.resolve(Response.json({ key: serverKey }));
    if (url.includes('/alerts/')) {
      const parsed = typeof body === 'string' ? (JSON.parse(body) as Sent['body']) : null;
      sent.push({ method, url, body: parsed });
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.includes('/trips/')) trips += 1;
    return Promise.resolve(
      Response.json(
        url.endsWith('/routes/90')
          ? route
          : url.endsWith('/vehicles')
            ? vehicles([])
            : url.includes('/departures')
              ? departures()
              : url.includes('/journeys')
                ? journeys()
                : trip(url.endsWith('/t1') ? 't1' : 't2', url.endsWith('/t1') ? 1 : null),
      ),
    );
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const page = () => document.body.textContent;
const press = (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (label: string, value: string) => {
  const input = screen.getByRole('textbox', { name: label });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

async function open() {
  render(<App />);
  await pass(0);
  await pass(0);
}

/** The bus leaves Rosehurst Dr at 12:18. */
async function openJourney() {
  await open();
  press('Where to?');
  type('To', 'canberra');
  type('From', 'rosehurst');
  await pass(0);
  press(/12:18 p.m. to 12:44 p.m./);
  await pass(0);
}

async function setReminder() {
  await openJourney();
  press('Remind me to leave');
  await pass(0);
}

const last = () => sent.at(-1);

it('sets, changes and cancels a reminder', async () => {
  allowAlerts();
  await setReminder();
  // A 5 minute walk, and 2 minutes to get going.
  expect(page()).toContain('Reminder set');
  expect(page()).toContain('leave at about 12:11 p.m.');
  expect(last()).toMatchObject({
    method: 'PUT',
    body: {
      purpose: 'reminder',
      departure: '2026-12-24T12:18:00-05:00',
      walkMinutes: 5,
      onBoard: false,
      rides: [
        { tripId: 't1', board: '4531', alight: '6002' },
        { tripId: 't2', board: '2244', alight: '2208' },
      ],
    },
  });

  press('One minute more');
  await pass(0);
  expect(page()).toContain('leave at about 12:10 p.m.');
  expect(last()?.body).toMatchObject({ walkMinutes: 6 });

  const url = last()?.url;
  press('Cancel reminder');
  await pass(0);
  expect(last()).toEqual({ method: 'DELETE', url, body: null });
  expect(page()).not.toContain('Reminder set');
});

it('explains why there can be no reminder', async () => {
  allowAlerts();
  answer = 'denied';
  await setReminder();
  expect(page()).toContain('Notifications are blocked');
  expect(page()).not.toContain('Reminder set');
  expect(sent).toEqual([]);
});

it('starts the trip when "Leave now" is tapped, under the same ID', async () => {
  allowAlerts();
  await setReminder();
  const url = last()?.url ?? '';
  cleanup();

  // The phone closed the app, and the tap opens it again.
  window.history.replaceState(null, '', `/?alert=${url.split('/').at(-1) ?? ''}`);
  await open();
  expect(page()).toContain('Bus in 18 min');
  expect(page()).toContain('Alerts are on');
  expect(window.location.search).toBe('');
  expect(last()).toMatchObject({ method: 'PUT', url, body: { purpose: 'ride', walkMinutes: 5 } });
  expect(sent.some(({ method }) => method === 'DELETE')).toBe(false);

  press('End');
  await pass(0);
  expect(last()).toEqual({ method: 'DELETE', url, body: null });
});

it('starts the trip from a tap while the app is open', async () => {
  const worker = allowAlerts();
  await setReminder();
  const id = last()?.url.split('/').at(-1);
  act(() => {
    worker.dispatchEvent(new MessageEvent('message', { data: { alert: id } }));
  });
  await pass(0);
  expect(page()).toContain('Bus in 18 min');
});

it('turns alerts on during a trip', async () => {
  allowAlerts();
  await openJourney();
  press('Start');
  await pass(0);
  expect(sent).toEqual([]);
  press('Alert me before my stop');
  await pass(0);
  expect(last()?.body).toMatchObject({ purpose: 'ride', onBoard: false });
  press("I'm on the bus");
  await pass(0);
  expect(last()?.body).toMatchObject({ onBoard: true });
});

it('restores alerts after the server restarts', async () => {
  allowAlerts();
  await setReminder();
  const before = sent.length;
  await pass(60);
  expect(sent.length).toBe(before + 1);
  expect(subscribe).toHaveBeenCalledTimes(1);

  serverKey = 'key-2';
  await pass(60);
  expect(subscribe).toHaveBeenCalledTimes(2);
  expect(last()?.body).toMatchObject({
    subscription: { endpoint: 'https://web.push.apple.com/key-2' },
  });
});

it('refreshes a trip on request and by itself', async () => {
  await openJourney();
  press('Start');
  await pass(0);
  await pass(5);
  expect(page()).toContain('Updated 5 sec ago');
  const before = trips;
  press('Refresh');
  await pass(0);
  expect(page()).toContain('Updated 0 sec ago');
  expect(trips).toBe(before + 2);
  await pass(15);
  expect(trips).toBe(before + 4);
});
