/** The backend's response types. Keep in step with backend/src/api. */

export type Branch = 'terragar' | 'copenhagen' | 'other';
export type Freshness = 'live' | 'stale' | 'expired' | 'unknown';
export type FeedStatus = 'ok' | 'delayed' | 'unavailable';

export interface StopSummary {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface RouteStop extends StopSummary {
  branches: Branch[];
  /** Which way buses travel here, in degrees clockwise from north. */
  heading: number | null;
}

export interface RouteShape {
  id: string;
  branch: Branch;
  points: [latitude: number, longitude: number][];
}

export interface RouteResponse {
  shortName: string;
  longName: string;
  scheduleValidFrom: string;
  scheduleValidTo: string;
  terminalStopId: string | null;
  stops: RouteStop[];
  shapes: RouteShape[];
}

export interface Vehicle {
  id: string;
  label: string | null;
  tripId: string | null;
  headsign: string | null;
  branch: Branch;
  latitude: number;
  longitude: number;
  bearing: number | null;
  speedKmh: number | null;
  motion: 'moving' | 'stopped' | 'unknown';
  freshness: Freshness;
  reportedAt: string | null;
  ageSeconds: number | null;
  nearestStop: { id: string; name: string; meters: number } | null;
  straightLineMetersToMeadowvale: number | null;
  /** Left to drive. `null` if the bus's place on its route is not certain. */
  routeMetersToMeadowvale: number | null;
  meadowvaleArrival: { scheduledTime: string; estimatedTime: string | null } | null;
}

export interface VehiclesResponse {
  feedStatus: FeedStatus;
  feedPublishedAt: string | null;
  staleAfterSeconds: number;
  expiresAfterSeconds: number;
  expiredCount: number;
  vehicles: Vehicle[];
}

export type CallStatus = 'scheduled' | 'predicted' | 'due' | 'departed' | 'canceled';
export type EstimateSource = 'miway' | 'position' | 'previous_trip';
export type ServiceStatus = 'scheduled' | 'ended' | 'no_service' | 'unknown';

export interface BusSummary {
  id: string;
  label: string | null;
  freshness: Freshness;
}

export interface Departure {
  tripId: string;
  headsign: string;
  branch: Branch;
  serviceDate: string;
  scheduledDeparture: string;
  predictedDeparture: string | null;
  estimateSource: EstimateSource | null;
  status: CallStatus;
  vehicle: BusSummary | null;
}

export interface DeparturesResponse {
  stop: StopSummary;
  date: string;
  serviceStatus: ServiceStatus;
  nextServiceDate: string | null;
  predictionsStatus: FeedStatus | null;
  departures: Departure[];
}

export interface Call {
  stop: StopSummary;
  scheduledTime: string;
  estimatedTime: string | null;
  estimateSource: EstimateSource | null;
  status: CallStatus;
}

export interface Ride {
  tripId: string;
  headsign: string;
  branch: Branch;
  vehicle: BusSummary | null;
  board: Call;
  alight: Call;
  /** Every stop that would do, if asked for. Missing from older servers. */
  boardChoices?: Call[];
  alightChoices?: Call[];
}

/** One ride, or two that meet at Meadowvale. */
export type Journey =
  | { transfer: 'none'; rides: [Ride] }
  | { transfer: 'stay_onboard' | 'change_buses'; rides: [Ride, Ride] };

export interface JourneysResponse {
  date: string;
  serviceStatus: ServiceStatus;
  nextServiceDate: string | null;
  predictionsStatus: FeedStatus;
  journeys: Journey[];
  canceledDepartures: string[];
}

export interface TripStop extends StopSummary {
  scheduledArrival: string;
  /** Later than the arrival where the bus waits. */
  scheduledDeparture: string;
  /** `null` once the bus has left, and when only the schedule is known. */
  estimatedTime: string | null;
  /** Only for a stop where the bus waits. `estimatedTime` is then when it leaves. */
  estimatedArrival: string | null;
  estimateSource: EstimateSource | null;
  status: CallStatus;
}

export interface TripResponse {
  id: string;
  headsign: string;
  branch: Branch;
  shapeId: string | null;
  /** The bus now running this trip. */
  vehicle: BusSummary | null;
  stops: TripStop[];
  nextTrip: {
    id: string;
    headsign: string;
    branch: Branch;
    scheduledDeparture: string;
    /** `false` means not confirmed. */
    stayOnboard: boolean;
  } | null;
}

export interface AlertsRequest {
  subscription: PushSubscription;
  /** A reminder ends when the bus leaves. A ride goes on to the last stop. */
  purpose: 'reminder' | 'ride';
  rides: { tripId: string; board: string; alight: string }[];
  departure: string;
  walkMinutes: number | null;
  onBoard: boolean;
}
