import { useCallback, useRef, useState } from 'react';

import { type AlertPlan, canReceiveAlerts, syncAlerts } from '../services/alerts';
import { loadAlertsOn, loadReminders, saveAlertsOn, saveReminders } from '../services/preferences';
import type { Journey } from '../types/api';
import type { ActiveRide, Ends, Reminder } from '../types/ui';
import { newId } from '../utils/ids';
import { canInstallOnApple } from '../utils/install';
import { usePolling } from './usePolling';

export type AlertStatus =
  | 'on'
  | 'off'
  | 'denied'
  /** Works on this iPhone, but only in the installed app. */
  | 'install'
  | 'unsupported';

export interface Alerts {
  status: AlertStatus;
  /** Whether the server has everything we want to hear about. */
  isSet: boolean;
  problem: string | null;
  reminders: Reminder[];
  /** Asks for permission, so call it straight from a tap. */
  turnOn: () => Promise<boolean>;
  turnOff: () => void;
  remind: (journey: Journey, walkMinutes: number, ends?: Ends) => void;
  setWalk: (id: string, walkMinutes: number) => void;
  cancel: (id: string) => void;
}

const REPEAT_MS = 60_000;
/** A bus this late may still come. */
const REMINDER_EXPIRES_MS = 60 * 60_000;

/** Keeps the server's list of alerts in step with the trip and the reminders. */
export function useAlerts(ride: ActiveRide | null, now: number): Alerts {
  const [wanted, setWanted] = useState(loadAlertsOn);
  const [permission, setPermission] = useState(() =>
    canReceiveAlerts() ? Notification.permission : null,
  );
  const [saved, setSaved] = useState(loadReminders);
  const reminders = saved.filter(
    ({ journey }) => now < Date.parse(journey.rides[0].board.scheduledTime) + REMINDER_EXPIRES_MS,
  );
  const status: AlertStatus =
    permission === null
      ? canInstallOnApple()
        ? 'install'
        : 'unsupported'
      : permission === 'denied'
        ? 'denied'
        : wanted && permission === 'granted'
          ? 'on'
          : 'off';

  const plans: AlertPlan[] = [];
  if (status === 'on') {
    plans.push(
      ...reminders.map((item) => ({ ...item, purpose: 'reminder' as const, onBoard: false })),
    );
    if (ride) {
      plans.push({
        id: ride.alertId,
        purpose: 'ride',
        journey: ride.journey,
        walkMinutes: ride.walkMinutes,
        onBoard: ride.boarded[0] === true,
      });
    }
  }
  // As text, so that only a real change is sent at once.
  const text = JSON.stringify(plans);
  const sent = useRef(new Set<string>());
  const sync = useCallback(
    async (signal: AbortSignal) => {
      await syncAlerts(JSON.parse(text) as AlertPlan[], sent.current, signal);
      return text;
    },
    [text],
  );
  const { data, error } = usePolling(sync, plans.length > 0 ? REPEAT_MS : null);

  const change = useCallback((next: (previous: Reminder[]) => Reminder[]) => {
    setSaved((previous) => {
      const changed = next(previous);
      saveReminders(changed);
      return changed;
    });
  }, []);
  const turnOn = useCallback(async () => {
    const answer = await Notification.requestPermission();
    setPermission(answer);
    if (answer !== 'granted') return false;
    setWanted(true);
    saveAlertsOn(true);
    return true;
  }, []);
  const turnOff = useCallback(() => {
    setWanted(false);
    saveAlertsOn(false);
    // They could no longer do anything.
    change(() => []);
  }, [change]);
  const remind = useCallback(
    (journey: Journey, walkMinutes: number, ends?: Ends) => {
      change((previous) => [...previous, { id: newId(), journey, ends, walkMinutes }]);
    },
    [change],
  );
  const setWalk = useCallback(
    (id: string, walkMinutes: number) => {
      change((previous) =>
        previous.map((item) => (item.id === id ? { ...item, walkMinutes } : item)),
      );
    },
    [change],
  );
  const cancel = useCallback(
    (id: string) => {
      change((previous) => previous.filter((item) => item.id !== id));
    },
    [change],
  );

  return {
    status,
    isSet: data === text,
    problem: plans.length > 0 && error ? error.message : null,
    reminders,
    turnOn,
    turnOff,
    remind,
    setWalk,
    cancel,
  };
}

export const reminderFor = (reminders: Reminder[], journey: Journey) => {
  const [{ tripId, board }] = journey.rides;
  return reminders.find(({ journey: { rides } }) => {
    const [first] = rides;
    return first.tripId === tripId && first.board.scheduledTime === board.scheduledTime;
  });
};
