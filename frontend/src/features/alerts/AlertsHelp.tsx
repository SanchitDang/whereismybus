import type { Alerts, AlertStatus } from '../../hooks/useAlerts';

/** Why alerts can't be turned on here, and what to do about it. */
export function AlertsHelp({ status }: { status: AlertStatus }) {
  if (status === 'install') {
    return (
      <p className="warning">
        An iPhone allows alerts only in the installed app. Open the Share menu, choose Add to Home
        Screen, and open the app from there.
      </p>
    );
  }
  if (status === 'denied') {
    return (
      <p className="warning">
        Notifications are blocked. Allow them for this app in your phone&apos;s Settings, under
        Notifications, then open the app again.
      </p>
    );
  }
  if (status === 'unsupported') {
    return <p className="warning">This browser can&apos;t receive alerts.</p>;
  }
  return null;
}

export function AlertsProblem({ alerts }: { alerts: Alerts }) {
  return alerts.problem ? (
    <p className="warning">Your alerts may not arrive. {alerts.problem}</p>
  ) : null;
}

/** For the trip under way. */
export function RideAlerts({ alerts }: { alerts: Alerts }) {
  if (alerts.status === 'on') {
    return alerts.problem ? (
      <AlertsProblem alerts={alerts} />
    ) : (
      <p className="hint">
        {alerts.isSet
          ? "Alerts are on. We'll tell you 3 stops before yours, then again at the last one."
          : 'Turning on alerts…'}
      </p>
    );
  }
  if (alerts.status !== 'off') return <AlertsHelp status={alerts.status} />;
  return (
    <button type="button" className="button" onClick={() => void alerts.turnOn()}>
      Alert me before my stop
    </button>
  );
}
