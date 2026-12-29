import type { Journey } from '../types/api';
import { fetchAlertKey, removeAlerts, setAlerts } from './api';
import { loadPushKey, savePushKey } from './preferences';

/** What the server follows for us: stops and times, but no places. */
export interface AlertPlan {
  id: string;
  purpose: 'reminder' | 'ride';
  journey: Journey;
  walkMinutes: number | null;
  onBoard: boolean;
}

export const canReceiveAlerts = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const WORKER_WAIT_MS = 10_000;

/** The service worker, which receives alerts while the app is closed. */
function worker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    // `ready` waits for ever if the worker could not be installed.
    new Promise<never>((_, reject) => {
      window.setTimeout(() => {
        reject(new Error('This browser did not start the part that receives alerts.'));
      }, WORKER_WAIT_MS);
    }),
  ]);
}

/** A subscription belongs to the server's key, which changes in a restart. */
async function subscribe(key: string): Promise<PushSubscription> {
  const { pushManager } = await worker();
  const current = await pushManager.getSubscription();
  if (current && loadPushKey() === key) return current;
  await current?.unsubscribe();
  const subscription = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  savePushKey(key);
  return subscription;
}

/**
 * Makes the server's list match ours. `sent` holds the IDs that the server has.
 * Repeating this is harmless, and restores alerts that a restart has lost.
 */
export async function syncAlerts(plans: AlertPlan[], sent: Set<string>, signal: AbortSignal) {
  for (const id of sent) {
    if (plans.some((plan) => plan.id === id)) continue;
    await removeAlerts(id, signal);
    sent.delete(id);
  }
  if (plans.length === 0) return;
  const subscription = await subscribe(await fetchAlertKey(signal));
  await Promise.all(
    plans.map(({ id, purpose, journey, walkMinutes, onBoard }) => {
      // The answer may get lost, so count it as sent from here on.
      sent.add(id);
      return setAlerts(
        id,
        {
          subscription,
          purpose,
          rides: journey.rides.map(({ tripId, board, alight }) => ({
            tripId,
            board: board.stop.id,
            alight: alight.stop.id,
          })),
          departure: journey.rides[0].board.scheduledTime,
          walkMinutes,
          onBoard,
        },
        signal,
      );
    }),
  );
}
