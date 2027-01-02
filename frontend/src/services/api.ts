import type {
  AlertsRequest,
  DeparturesResponse,
  JourneysResponse,
  RouteResponse,
  TripResponse,
  VehiclesResponse,
} from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? '';

/** The free server can sleep and then needs about a minute to wake. */
const TIMEOUT_MS = 75_000;

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

async function request(
  path: string,
  signal: AbortSignal,
  options: RequestInit = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(BASE_URL + path, {
      ...options,
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
  } catch (error) {
    // The caller cancelled, so this is not a failure to report.
    if (signal.aborted) throw error;
    throw new ApiError('OFFLINE', "Can't reach the server. Check your connection.");
  }

  // A host's own error page is HTML, so the body may not be JSON.
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && (body !== null || response.status === 204)) return body;
  throw toApiError(body);
}

const get = async <T>(path: string, signal: AbortSignal) => (await request(path, signal)) as T;

function toApiError(body: unknown): ApiError {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const { code, message } = body.error as { code: string; message: string };
    return new ApiError(code, message);
  }
  return new ApiError('BAD_RESPONSE', 'The server gave an unexpected answer. Try again soon.');
}

export const fetchRoute = (signal: AbortSignal) => get<RouteResponse>('/api/v1/routes/90', signal);

export const fetchVehicles = (signal: AbortSignal) =>
  get<VehiclesResponse>('/api/v1/routes/90/vehicles', signal);

export const fetchDepartures = (stopId: string, limit: number, signal: AbortSignal) =>
  get<DeparturesResponse>(
    `/api/v1/stops/${encodeURIComponent(stopId)}/departures?limit=${limit}`,
    signal,
  );

export const fetchJourneys = (
  from: string[],
  to: string[],
  limit: number | null,
  withChoices: boolean,
  signal: AbortSignal,
) => {
  const ids = (stops: string[]) => stops.map(encodeURIComponent).join(',');
  const most = limit === null ? '' : `&limit=${limit}`;
  const choices = withChoices ? '&choices=true' : '';
  return get<JourneysResponse>(
    `/api/v1/journeys?from=${ids(from)}&to=${ids(to)}${most}${choices}`,
    signal,
  );
};

export const fetchTrip = (tripId: string, signal: AbortSignal) =>
  get<TripResponse>(`/api/v1/trips/${encodeURIComponent(tripId)}`, signal);

export const fetchAlertKey = async (signal: AbortSignal) =>
  (await get<{ key: string }>('/api/v1/alerts/key', signal)).key;

export const setAlerts = (id: string, body: AlertsRequest, signal: AbortSignal) =>
  request(`/api/v1/alerts/${id}`, signal, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const removeAlerts = (id: string, signal: AbortSignal) =>
  request(`/api/v1/alerts/${id}`, signal, { method: 'DELETE' });
