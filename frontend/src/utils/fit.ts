import type { Call, Journey, JourneysResponse, Ride } from '../types/api';
import type { Place, Position } from '../types/ui';
import { exactWalkMinutes, metersBetween, walkTo } from './places';

/** A minute of walking is as bad as this many on the bus, so a stop nearby beats
 * a slightly quicker trip. */
const WALK_WEIGHT = 3;

const timeOf = (call: Call) => Date.parse(call.estimatedTime ?? call.scheduledTime) / 60_000;
/** What a walk costs, in minutes on the bus. */
const costOfWalk = (place: Position | null, { stop }: Call) =>
  place ? WALK_WEIGHT * exactWalkMinutes(metersBetween(place, stop)) : 0;
const lastOf = (journey: Journey) => journey.rides[1] ?? journey.rides[0];

/** The same journey, from and to the stops that suit these places best. */
function fitJourney(journey: Journey, from: Position | null, to: Position | null): Journey {
  const best = (choices: Call[] | undefined, usual: Call, cost: (call: Call) => number) =>
    (choices ?? []).reduce((a, b) => (cost(b) < cost(a) ? b : a), choices?.[0] ?? usual);
  const last = lastOf(journey);
  // Every stop to get on at comes before every stop to get off at, so the two
  // can be chosen apart.
  const board = best(
    journey.rides[0].boardChoices,
    journey.rides[0].board,
    (call) => costOfWalk(from, call) - timeOf(call),
  );
  const alight = best(
    last.alightChoices,
    last.alight,
    (call) => costOfWalk(to, call) + timeOf(call),
  );
  // The choices have served their purpose, and journeys get saved.
  const plain = ({ tripId, headsign, branch, vehicle, ...calls }: Ride): Ride => ({
    tripId,
    headsign,
    branch,
    vehicle,
    board: calls.board,
    alight: calls.alight,
  });
  return journey.transfer === 'none'
    ? { transfer: 'none', rides: [{ ...plain(journey.rides[0]), board, alight }] }
    : {
        transfer: journey.transfer,
        rides: [
          { ...plain(journey.rides[0]), board },
          { ...plain(journey.rides[1]), alight },
        ],
      };
}

/**
 * Picks the stops for two places. The server doesn't know where the places are,
 * so it lists every stop that would do and leaves the choice to us.
 */
export function fitJourneys(
  response: JourneysResponse,
  from: Position | null,
  to: Position | null,
): JourneysResponse {
  if (!from && !to) return response;
  const fitted = response.journeys
    .map((journey) => {
      const fit = fitJourney(journey, from, to);
      const { board } = fit.rides[0];
      const { alight } = lastOf(fit);
      return {
        journey: fit,
        boards: timeOf(board),
        // Walking counts for more, so a long walk makes a trip start sooner.
        starts: timeOf(board) - costOfWalk(from, board),
        ends: timeOf(alight) + costOfWalk(to, alight),
      };
    })
    .sort((a, b) => a.boards - b.boards);
  // As on the server: leave out a trip if a later one ends as soon, but never
  // replace staying onboard by a change, which can go wrong.
  const changes = (journey: Journey) => journey.transfer === 'change_buses';
  const journeys = fitted
    .filter(
      (one, index) =>
        !fitted
          .slice(index + 1)
          .some(
            (later) =>
              later.starts >= one.starts &&
              later.ends <= one.ends &&
              (changes(one.journey) || !changes(later.journey)),
          ),
    )
    .map(({ journey }) => journey);
  return { ...response, journeys };
}

/** Minutes to walk before and after the buses. 0 where there is no walk. */
export const walksOf = (journey: Journey, from: Place | null, to: Place | null) => ({
  before: from?.position ? (walkTo(from.position, journey.rides[0].board.stop) ?? 0) : 0,
  after: to?.position ? (walkTo(to.position, lastOf(journey).alight.stop) ?? 0) : 0,
});
