import { Icon } from '../../components/Icon';
import { RouteBadge } from '../../components/RouteBadge';
import type { Alerts } from '../../hooks/useAlerts';
import type { Reminder } from '../../types/ui';
import { formatTime } from '../../utils/time';
import { AlertsProblem } from './AlertsHelp';

/** Matches HEAD_START in backend/src/domain/alerts.rs. */
const HEAD_START_MINUTES = 2;
const LONGEST_WALK_MINUTES = 60;

interface Props {
  reminder: Reminder;
  alerts: Alerts;
  /** When the bus is now expected, if it is known here. */
  expected: string | null;
  /** Only where nothing else says which bus this is about. */
  onStart?: () => void;
}

export function ReminderCard({ reminder, alerts, expected, onStart }: Props) {
  const { id, journey, walkMinutes } = reminder;
  const [ride] = journey.rides;
  const { board } = ride;
  const leaveAt =
    Date.parse(expected ?? board.scheduledTime) - (walkMinutes + HEAD_START_MINUTES) * 60_000;
  const step = (by: number, name: string, sign: string) => (
    <button
      type="button"
      className="round"
      aria-label={name}
      disabled={walkMinutes + by < 1 || walkMinutes + by > LONGEST_WALK_MINUTES}
      onClick={() => {
        alerts.setWalk(id, walkMinutes + by);
      }}
    >
      {sign}
    </button>
  );
  return (
    <div className="reminder" data-branch={ride.branch}>
      {onStart && (
        <p className="reminder-bus">
          <RouteBadge ride={ride} />
          <span>
            {formatTime(board.scheduledTime)} from {board.stop.name}
          </span>
        </p>
      )}
      <p>
        <Icon name="bell" />
        <span>
          <strong>
            {alerts.isSet ? 'Reminder set' : alerts.problem ? 'Reminder not set' : 'Setting…'}
          </strong>
          <span className="muted">
            We&apos;ll tell you to leave at about {formatTime(leaveAt)}
            {expected === null && ', or later if the bus is late'}, and if the bus runs early or
            late.
          </span>
        </span>
      </p>
      <AlertsProblem alerts={alerts} />
      <div className="reminder-walk">
        <span>Walk to the stop</span>
        {step(-1, 'One minute less', '−')}
        <strong>{walkMinutes} min</strong>
        {step(1, 'One minute more', '+')}
      </div>
      <div className="actions">
        {onStart && (
          <button type="button" className="button primary" onClick={onStart}>
            Start trip
          </button>
        )}
        <button
          type="button"
          className="button"
          onClick={() => {
            alerts.cancel(id);
          }}
        >
          Cancel reminder
        </button>
      </div>
    </div>
  );
}
