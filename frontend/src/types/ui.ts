import type { Journey } from './api';

export type BranchChoice = 'all' | 'terragar' | 'copenhagen';

export interface Selection {
  kind: 'bus' | 'stop';
  id: string;
}

export interface Position {
  latitude: number;
  longitude: number;
}

/** One reading of where this phone is. It never leaves the device. */
export interface Fix extends Position {
  /** By this device's clock. */
  time: number;
  /** Metres the reading may be off by. */
  accuracy: number;
}

/** Somewhere a trip can start or end. */
export interface Place {
  label: string;
  detail: string;
  stopIds: string[];
  /** Set for a place that is not itself a stop, such as an address. It stays on
   * this device. */
  position?: Position;
  /** Marks the place that stands for where the phone was when it was chosen. */
  here?: boolean;
}

/** Where a trip really starts and ends, beyond its stops. */
export interface Ends {
  from: Place;
  to: Place;
}

/** A journey that someone has started. */
export interface ActiveRide {
  journey: Journey;
  /** Missing for a ride started from a bus, or saved by an older version. */
  ends?: Ends | undefined;
  startedAt: number;
  /** Whether they are on the bus of each ride. */
  boarded: boolean[];
  /** Names this trip's alerts to the server. */
  alertId: string;
  /** The walk to the first stop. `null` if there is none, or nobody knows. */
  walkMinutes: number | null;
}

/** A bus to be told about in time to walk to it. */
export interface Reminder {
  id: string;
  journey: Journey;
  ends?: Ends | undefined;
  walkMinutes: number;
}

export type View =
  | { kind: 'home' }
  | Selection
  | { kind: 'journey'; from: Place; to: Place }
  | { kind: 'ride' }
  | { kind: 'places' }
  | { kind: 'settings' };
