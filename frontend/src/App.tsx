import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';

import { BranchFilter } from './components/BranchFilter';
import { Icon } from './components/Icon';
import { Loading } from './components/Loading';
import { Notice } from './components/Notice';
import { Sheet, type Snap } from './components/Sheet';
import { RouteBadge } from './components/RouteBadge';
import { TopBar } from './components/TopBar';
import { Updated } from './components/Updated';
import { AlertsHelp, RideAlerts } from './features/alerts/AlertsHelp';
import { ReminderCard } from './features/alerts/ReminderCard';
import { BusDetails } from './features/buses/BusDetails';
import { BusList } from './features/buses/BusList';
import { expected, lastRide } from './features/journeys/Itinerary';
import { JourneyView } from './features/journeys/JourneyView';
import { PlacesForm } from './features/journeys/PlacesForm';
import { Trips } from './features/journeys/Trips';
import { RideView } from './features/ride/RideView';
import { PickSpot } from './features/search/PickSpot';
import { type Draft, SearchView } from './features/search/SearchView';
import { LocationDenied, Settings } from './features/settings/Settings';
import { Departures } from './features/stops/Departures';
import { StopDetails } from './features/stops/StopDetails';
import { reminderFor, useAlerts } from './hooks/useAlerts';
import { useBusWithPhone } from './hooks/useBusWithPhone';
import { useLocation } from './hooks/useLocation';
import { useMedia } from './hooks/useMedia';
import { useNow } from './hooks/useNow';
import { usePolling } from './hooks/usePolling';
import { useSavedPlaces } from './hooks/useSavedPlaces';
import { useTheme } from './hooks/useTheme';
import { useTrip } from './hooks/useTrip';
import { RouteMap } from './map/RouteMap';
import { useMapFocus } from './map/useMapFocus';
import { fetchRoute, fetchVehicles } from './services/api';
import { loadRide, saveRide } from './services/preferences';
import type { Journey, TripResponse } from './types/api';
import type {
  ActiveRide,
  BranchChoice,
  Ends,
  Place,
  Position,
  Reminder,
  Selection,
  View,
} from './types/ui';
import { newId } from './utils/ids';
import { canInstallOnApple } from './utils/install';
import { agedVehicles, busNumber } from './utils/live';
import {
  metersBetween,
  nearestStopText,
  placeAt,
  placeHere,
  placeOf,
  separate,
  walkStart,
  walkTo,
} from './utils/places';
import { type RideState, isLeft, rideState } from './utils/ride';

const REFRESH_MS = 15_000;
/** An older reading no longer says where the phone is. */
const FIX_EXPIRES_MS = 60_000;
const NEAR_METERS = 800;
/** A first guess for someone whose location is off. They can change it. */
const USUAL_WALK_MINUTES = 5;
/** Matches the layout rules in styles.css. */
const COLUMN = '(min-width: 52rem), (max-height: 30rem) and (min-width: 36rem)';
const HOME: View = { kind: 'home' };

export function App() {
  const now = useNow();
  const route = usePolling(fetchRoute, null);
  const live = usePolling(fetchVehicles, REFRESH_MS);
  const location = useLocation();
  const theme = useTheme();
  const isColumn = useMedia(COLUMN);
  const { places, update: updatePlaces } = useSavedPlaces();

  const [branch, setBranch] = useState<BranchChoice>('all');
  const [ride, setRide] = useState<ActiveRide | null>(() => loadRide(Date.now()));
  const [views, setViews] = useState<View[]>(() => (ride ? [HOME, { kind: 'ride' }] : [HOME]));
  const [snap, setSnap] = useState<Snap>(ride ? 'half' : 'peek');
  /** The first trip of the journey picked from the list. */
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Set while someone chooses a spot on the map for `draft.field`. */
  const [picking, setPicking] = useState<{ draft: Draft; spot: Place | null } | null>(null);
  const [shown, setShown] = useState<Journey | null>(null);
  const [following, setFollowing] = useState(true);
  /** Counts presses of the location button. Each one moves the map again. */
  const [located, setLocated] = useState(0);
  const alerts = useAlerts(ride, now);
  /** Set once someone asked for alerts that this browser can't give. */
  const [askedForAlerts, setAskedForAlerts] = useState(false);
  const [tapped, setTapped] = useState(tappedAlert);
  const view = views.at(-1) ?? HOME;

  useEffect(() => {
    saveRide(ride);
  }, [ride]);

  useEffect(() => {
    // Opening the app again later must not repeat the tap.
    if (tappedAlert() !== null) window.history.replaceState(null, '', '/');
    if (!('serviceWorker' in navigator)) return;
    const onMessage = ({ data }: MessageEvent<{ alert?: string } | null>) => {
      if (data?.alert) setTapped(data.alert);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, []);

  const open = useCallback((next: View) => {
    setViews((previous) => {
      const top = previous.at(-1);
      // Going from bus to bus or stop to stop should not need many steps back.
      return top?.kind === next.kind ? [...previous.slice(0, -1), next] : [...previous, next];
    });
    setSnap('half');
    setLocated(0);
  }, []);
  const close = useCallback(() => {
    setViews((previous) => (previous.length > 1 ? previous.slice(0, -1) : previous));
    setLocated(0);
  }, []);
  const selectBus = useCallback(
    (id: string) => {
      open({ kind: 'bus', id });
    },
    [open],
  );
  const selectStop = useCallback(
    (id: string) => {
      open({ kind: 'stop', id });
    },
    [open],
  );
  const explore = useCallback(() => {
    setFollowing(false);
  }, []);

  // Ages change every second, but the map only needs a change every ten.
  const mapTime = Math.floor(now / 10_000) * 10_000;
  const allAt = useCallback(
    (time: number) =>
      live.data && live.receivedAt !== null ? agedVehicles(live.data, live.receivedAt, time) : [],
    [live.data, live.receivedAt],
  );
  const inBranch = useCallback(
    (vehicle: { branch: string }) => branch === 'all' || vehicle.branch === branch,
    [branch],
  );
  const mapVehicles = useMemo(() => allAt(mapTime).filter(inBranch), [allAt, mapTime, inBranch]);
  const allVehicles = allAt(now);
  const vehicles = allVehicles.filter(inBranch);

  const stops = useMemo(() => route.data?.stops ?? [], [route.data]);
  const latestFix = location.track.at(-1) ?? null;
  const phone = latestFix && now - latestFix.time < FIX_EXPIRES_MS ? latestFix : null;
  const here = useMemo(() => (phone ? placeHere(phone, stops) : null), [phone, stops]);
  const busWithPhone = useBusWithPhone(live, location.track);

  // The bus being looked at.
  const bus = view.kind === 'bus' ? allVehicles.find((item) => item.id === view.id) : undefined;
  const busTrip = useTrip(bus?.tripId ?? null, REFRESH_MS).data;
  const followingTrip = busTrip?.nextTrip;
  const busNextTrip = useTrip(followingTrip?.stayOnboard ? followingTrip.id : null, null).data;
  const stop = view.kind === 'stop' ? stops.find((item) => item.id === view.id) : undefined;

  // The trip under way.
  const firstTrip = useTrip(ride?.journey.rides[0].tripId ?? null, REFRESH_MS);
  const secondTrip = useTrip(ride?.journey.rides[1]?.tripId ?? null, REFRESH_MS);
  const rideTrips = [firstTrip.data, secondTrip.data];
  const state = ride && rideState(ride, rideTrips);
  const rideTrip = state?.leg === 1 ? secondTrip : firstTrip;
  const rideBusId = state ? (rideTrips[state.leg]?.vehicle?.id ?? null) : null;
  const confirmedByPhone = rideBusId !== null && rideBusId === busWithPhone;
  if (ride && state && confirmedByPhone && ride.boarded[state.leg] !== true) {
    setRide({ ...ride, boarded: withBoarded(ride, state.leg, true) });
  }

  // The trip being planned.
  const planned = view.kind === 'journey' ? shown : null;
  const plannedFirst = useTrip(planned?.rides[0].tripId ?? null, null).data;
  const plannedSecond = useTrip(planned?.rides[1]?.tripId ?? null, null).data;

  const savedStops = useMemo(() => {
    const labels = new Map<string, string | null>(places.favourites.map((id) => [id, null]));
    for (const [name, ids] of [
      ['Home', places.home],
      ['Gym', places.gym],
    ] as const) {
      ids.forEach((id) => labels.set(id, name));
    }
    return labels;
  }, [places]);
  const isRiding = view.kind === 'ride';
  const isAway = ride !== null && !isRiding;
  const plannedEnds = view.kind === 'journey' ? view : null;
  const canStart = view.kind === 'journey' && picked !== null && shown?.rides[0].tripId === picked;
  const focus = useMapFocus({
    view,
    route: route.data,
    savedStops,
    bus,
    busTrip,
    journey: isRiding ? (ride?.journey ?? null) : planned,
    ends: isRiding ? (ride?.ends ?? null) : plannedEnds,
    first: isRiding ? firstTrip.data : plannedFirst,
    second: isRiding ? secondTrip.data : plannedSecond,
    ride: isRiding ? state : null,
    phone,
    located,
    now,
  });
  const pickedField = picking?.draft.field ?? 'to';
  const rideBus = allVehicles.find((item) => item.id === rideBusId);
  const follow =
    following && located === 0 && isRiding && state?.phase.kind === 'riding'
      ? (phone ?? rideBus ?? null)
      : null;

  const favourites = stops.filter((item) => places.favourites.includes(item.id));
  const savedPlace = (name: 'home' | 'gym'): Place => ({
    label: name === 'home' ? 'Home' : 'Gym',
    detail: stops.find((item) => item.id === places[name][0])?.name ?? 'Saved stop',
    stopIds: places[name],
  });
  const hasTrips = places.home.length > 0 && places.gym.length > 0;

  /** Returns whether there can be a trip between the two. */
  const plan = (from: Place, to: Place): boolean => {
    const ends = separate({ from, to }, stops, route.data?.terminalStopId ?? null);
    if (!ends) return false;
    setDraft(null);
    setShown(null);
    setPicked(null);
    open({ kind: 'journey', ...ends });
    return true;
  };
  const pickSpot = (position: Position) => {
    const spot = placeAt(position, 'Spot on the map', nearestStopText(position, stops), stops);
    setPicking((current) => current && { ...current, spot });
  };
  const applySpot = (spot: Place) => {
    if (!picking) return;
    const { from, to, field } = picking.draft;
    setPicking(null);
    const ends = field === 'from' ? { from: spot, to } : { from: from ?? here, to: spot };
    if (ends.from && ends.to && plan(ends.from, ends.to)) return;
    setDraft({ ...ends, field: field === 'from' ? 'to' : 'from' });
  };
  /** One tap to a saved place, from here if we know where that is. */
  const goTo = (name: 'home' | 'gym') => {
    const to = savedPlace(name);
    const other = savedPlace(name === 'home' ? 'gym' : 'home');
    if (here && plan(here, to)) return;
    if (other.stopIds.length > 0) plan(other, to);
    else setDraft({ from: null, to, field: 'from' });
  };
  const begin = (
    journey: Journey,
    boarded: boolean,
    reminder: Reminder | undefined,
    ends: Ends | undefined,
  ) => {
    const { stop: boardAt } = journey.rides[0].board;
    const origin = walkStart(phone, ends?.from, boardAt);
    setRide({
      journey,
      ends,
      startedAt: now,
      boarded: [boarded, false],
      // The same ID, so that nothing is said twice.
      alertId: reminder?.id ?? newId(),
      walkMinutes: boarded ? null : (reminder?.walkMinutes ?? (origin && walkTo(origin, boardAt))),
    });
    if (reminder) alerts.cancel(reminder.id);
    setFollowing(true);
    setViews([HOME, { kind: 'ride' }]);
    setSnap('half');
    setLocated(0);
  };
  const start = (journey: Journey, ends?: Ends, boarded = false) => {
    begin(journey, boarded, reminderFor(alerts.reminders, journey), ends);
    // Asking here, after a tap, is when it makes sense to someone.
    if (location.status === 'off') location.turnOn();
  };
  const remind = async (journey: Journey, ends: Ends) => {
    const isOn = alerts.status === 'on' || (alerts.status === 'off' && (await alerts.turnOn()));
    setAskedForAlerts(!isOn);
    if (!isOn) return;
    // A reminder is for later, when they will be where the trip starts.
    const origin = ends.from.here ? phone : (ends.from.position ?? phone);
    const walk = origin && walkTo(origin, journey.rides[0].board.stop);
    alerts.remind(journey, walk ?? USUAL_WALK_MINUTES, ends);
  };
  // Tapping an alert leads to its trip, and "Leave now" starts it.
  if (tapped !== null) {
    setTapped(null);
    const reminder = alerts.reminders.find(({ id }) => id === tapped);
    if (reminder) begin(reminder.journey, false, reminder, reminder.ends);
    else if (ride && !isRiding) setViews([HOME, { kind: 'ride' }]);
  }
  const endRide = () => {
    setRide(null);
    setViews([HOME]);
  };
  const toggleFavourite = (id: string) => {
    const others = places.favourites.filter((item) => item !== id);
    const removing = others.length < places.favourites.length;
    updatePlaces({ ...places, favourites: removing ? others : [...others, id] });
  };

  const spot = picking?.spot ?? null;
  const pins = useMemo(
    () =>
      spot?.position ? [{ ...spot.position, kind: pickedField, label: spot.label }] : focus.pins,
    [spot, pickedField, focus.pins],
  );

  // Matches the heights of the dock's rows in styles.css.
  const dock = (canStart || isRiding ? 68 : 0) + (isAway ? 48 : 0);
  const peek = 150 + dock;
  const covered = {
    top: isColumn || isRiding ? 0 : 124,
    bottom: isColumn ? 0 : snap === 'peek' ? peek : Math.round(window.innerHeight * 0.5),
    left: isColumn ? 400 : 0,
  };

  return (
    <div
      className="app"
      data-snap={snap}
      data-view={view.kind}
      data-picking={picking !== null}
      style={{ '--peek': peek, '--dock': `${dock}px` } as CSSProperties}
    >
      <RouteMap
        route={route.data}
        vehicles={mapVehicles}
        branch={branch}
        selection={
          view.kind === 'bus' || view.kind === 'stop'
            ? view
            : busSelection(isRiding ? rideBusId : null)
        }
        highlightedShapeIds={focus.shapeIds}
        markedStops={focus.marked}
        stopsAhead={focus.ahead}
        pins={pins}
        walks={focus.walks}
        phone={phone}
        isDark={theme.isDark}
        camera={focus.camera}
        follow={follow}
        covered={covered}
        onSelect={open}
        onExplore={explore}
        onPickSpot={picking ? pickSpot : null}
      />
      {!isRiding && !picking && (
        <TopBar
          trip={view.kind === 'journey' ? { from: view.from.label, to: view.to.label } : null}
          live={live}
          onSearch={(field) => {
            setDraft(
              view.kind === 'journey'
                ? { from: view.from, to: view.to, field }
                : { from: null, to: null, field },
            );
          }}
          onSwap={() => {
            if (view.kind === 'journey') plan(view.to, view.from);
          }}
          onSettings={() => {
            open({ kind: 'settings' });
          }}
          onRefresh={() => {
            live.refresh();
            if (!route.data) route.refresh();
          }}
        >
          {(['home', 'gym'] as const).map(
            (name) =>
              places[name].length > 0 && (
                <button
                  key={name}
                  type="button"
                  className="chip"
                  onClick={() => {
                    goTo(name);
                  }}
                >
                  <Icon name={name} />
                  {name === 'home' ? 'Home' : 'Gym'}
                </button>
              ),
          )}
          <BranchFilter value={branch} onChange={setBranch} />
        </TopBar>
      )}
      <button
        type="button"
        className="locate"
        aria-label="Show my location"
        data-on={phone !== null}
        onClick={() => {
          if (location.status === 'off' || location.status === 'denied') location.turnOn();
          setFollowing(true);
          setLocated((count) => (isRiding && !following ? 0 : count + 1));
          if (snap === 'full') setSnap('half');
        }}
      >
        <Icon name="locate" />
      </button>

      {picking && (
        <PickSpot
          field={picking.draft.field}
          spot={picking.spot}
          onUse={applySpot}
          onCancel={() => {
            setDraft(picking.draft);
            setPicking(null);
          }}
        />
      )}

      <Sheet snap={snap} onSnap={setSnap}>
        {location.status === 'denied' && !isRiding && <LocationDenied />}
        {location.status === 'unavailable' && (
          <p className="warning">Your location can&apos;t be found right now.</p>
        )}
        {renderView()}
        {location.status === 'denied' && isRiding && <LocationDenied />}
      </Sheet>

      {dock > 0 && !picking && (
        <div className="dock">
          {canStart && (
            <div className="dock-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  start(shown, plannedEnds ?? undefined);
                }}
              >
                <Icon name="direction" />
                Start
              </button>
              {!reminderFor(alerts.reminders, shown) && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    if (plannedEnds) void remind(shown, plannedEnds);
                  }}
                >
                  <Icon name="bell" />
                  Remind me to leave
                </button>
              )}
            </div>
          )}
          {isRiding && ride && state && renderRideActions(ride, state)}
          {ride && isAway && (
            <button
              type="button"
              className="return-strip"
              onClick={() => {
                open({ kind: 'ride' });
              }}
            >
              <RouteBadge ride={ride.journey.rides[state?.leg ?? 0] ?? ride.journey.rides[0]} />
              <span>
                Your trip to{' '}
                {ride.ends?.to.position
                  ? ride.ends.to.label
                  : lastRide(ride.journey).alight.stop.name}
              </span>
              <Icon name="next" />
            </button>
          )}
        </div>
      )}

      {draft && (
        <SearchView
          draft={draft}
          stops={stops}
          places={places}
          terminalStopId={route.data?.terminalStopId ?? null}
          here={here}
          onLocate={location.turnOn}
          onPlan={plan}
          onPickOnMap={(next) => {
            setDraft(null);
            setPicking({ draft: next, spot: null });
          }}
          onOpenStop={(id) => {
            setDraft(null);
            selectStop(id);
          }}
          onClose={() => {
            setDraft(null);
          }}
        />
      )}
    </div>
  );

  function renderView() {
    switch (view.kind) {
      case 'home':
        return renderHome();
      case 'bus':
        return renderBus();
      case 'stop':
        return (
          stop && (
            <StopDetails
              key={stop.id}
              stop={stop}
              stops={stops}
              now={now}
              isFavourite={places.favourites.includes(stop.id)}
              onToggleFavourite={() => {
                toggleFavourite(stop.id);
              }}
              onFrom={() => {
                setDraft({ from: placeOf(stop, stops), to: null, field: 'to' });
              }}
              onTo={() => {
                const to = placeOf(stop, stops);
                if (!here || !plan(here, to)) setDraft({ from: null, to, field: 'from' });
              }}
              onClose={close}
            />
          )
        );
      case 'journey':
        return (
          <JourneyView
            key={JSON.stringify([view.from, view.to])}
            from={view.from}
            to={view.to}
            now={now}
            stops={stops}
            here={phone}
            picked={picked}
            trips={[plannedFirst, plannedSecond]}
            reminder={renderReminder()}
            onShow={setShown}
            onPick={(journey) => {
              setPicked(journey.rides[0].tripId);
              setSnap('half');
            }}
            onSelectStop={selectStop}
            onClose={() => {
              if (picked === null) close();
              else setPicked(null);
            }}
          />
        );
      case 'ride':
        return (
          ride &&
          state && (
            <RideView
              ride={ride}
              state={state}
              trips={rideTrips}
              stops={stops}
              now={now}
              here={phone}
              problem={(firstTrip.error ?? secondTrip.error)?.message ?? null}
              confirmedByPhone={confirmedByPhone}
              updated={
                <Updated
                  at={rideTrip.receivedAt}
                  now={now}
                  isLoading={rideTrip.loading}
                  onRefresh={() => {
                    firstTrip.refresh();
                    secondTrip.refresh();
                    live.refresh();
                  }}
                />
              }
              alerts={<RideAlerts alerts={alerts} />}
              onSelectBus={selectBus}
              onSelectStop={selectStop}
            />
          )
        );
      case 'places':
        return (
          route.data && (
            <PlacesForm stops={stops} places={places} onSave={updatePlaces} onClose={close} />
          )
        );
      case 'settings':
        return (
          <Settings
            theme={theme.theme}
            onTheme={theme.choose}
            location={location}
            alerts={alerts}
            onEditPlaces={() => {
              open({ kind: 'places' });
            }}
            onClose={close}
          />
        );
    }
  }

  function renderReminder() {
    if (!shown || shown.rides[0].tripId !== picked) return null;
    const reminder = reminderFor(alerts.reminders, shown);
    if (!reminder) return askedForAlerts && <AlertsHelp status={alerts.status} />;
    return (
      <ReminderCard reminder={reminder} alerts={alerts} expected={expected(shown.rides[0].board)} />
    );
  }

  function renderRideActions(current: ActiveRide, { leg, phase }: RideState) {
    const board = (boarded: boolean) => {
      setRide({ ...current, boarded: withBoarded(current, leg, boarded) });
    };
    const findNext = () => {
      const { rides } = current.journey;
      const [from, to] = [rides[leg] ?? rides[0], rides.at(-1) ?? rides[0]];
      const boardAt = stops.find((item) => item.id === from.board.stop.id);
      const alightAt = stops.find((item) => item.id === to.alight.stop.id);
      setRide(null);
      setViews([HOME]);
      if (!boardAt || !alightAt) return;
      // They are at the stop by now, but still going to the same place.
      const goal = current.ends?.to.position ? current.ends.to : placeOf(alightAt, stops);
      plan(placeOf(boardAt, stops), goal);
    };
    const button = (text: string, onClick: () => void, className = '') => (
      <button type="button" className={`button ${className}`} onClick={onClick}>
        {text}
      </button>
    );
    return (
      <div className="dock-actions">
        {phase.kind !== 'missed' && button('End', endRide, 'end')}
        {phase.kind === 'waiting' &&
          button("I'm on the bus", () => {
            board(true);
          })}
        {phase.kind === 'missed' && (
          <>
            {button(
              "Yes, I'm on it",
              () => {
                board(true);
              },
              'primary',
            )}
            {button('No, find the next bus', findNext)}
          </>
        )}
        {phase.kind === 'riding' &&
          !confirmedByPhone &&
          button("I'm not on it", () => {
            board(false);
          })}
      </div>
    );
  }

  function renderBus() {
    if (view.kind !== 'bus') return null;
    if (!bus) {
      return (
        <>
          <Notice title="This bus is no longer reporting">It may have finished its trip.</Notice>
          <button type="button" className="button" onClick={close}>
            Back
          </button>
        </>
      );
    }
    return (
      <BusDetails
        key={bus.id}
        vehicle={bus}
        trip={busTrip}
        nextTrip={busNextTrip}
        stops={stops}
        savedStops={savedStops}
        nearestStopId={phone && busTrip ? nearestOf(phone, busTrip) : null}
        now={now}
        isOnBoard={bus.id === busWithPhone}
        onRide={(journey) => {
          start(journey, undefined, true);
        }}
        onSelectStop={selectStop}
        onClose={close}
      />
    );
  }

  function renderHome() {
    const riding = busWithPhone ? allVehicles.find((item) => item.id === busWithPhone) : undefined;
    return (
      <>
        {!ride && riding && (
          <button
            type="button"
            className="banner"
            onClick={() => {
              selectBus(riding.id);
            }}
          >
            <strong>Looks like you&apos;re on bus {busNumber(riding)}</strong>
            <span>Choose your stop to count the stops left</span>
          </button>
        )}
        {alerts.reminders.length > 0 && (
          <section>
            <h2>Reminders</h2>
            {alerts.reminders.map((reminder) => (
              <ReminderCard
                key={reminder.id}
                reminder={reminder}
                alerts={alerts}
                expected={null}
                onStart={() => {
                  start(reminder.journey, reminder.ends);
                }}
              />
            ))}
          </section>
        )}
        {renderTrips()}
        {favourites.length > 0 && (
          <section>
            <h2>Favourite stops</h2>
            <ul className="rows">
              {favourites.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="favourite"
                    onClick={() => {
                      selectStop(item.id);
                    }}
                  >
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h2>Buses on the road</h2>
          {renderBuses()}
        </section>
        <section>
          <h2>Leaving Meadowvale</h2>
          {renderMeadowvale()}
        </section>
      </>
    );
  }

  function renderTrips() {
    const edit = () => {
      open({ kind: 'places' });
    };
    if (hasTrips) {
      return (
        <section>
          <h2>Your trips</h2>
          <Trips
            key={[...places.home, 'to', ...places.gym].join()}
            places={places}
            now={now}
            onOpen={(from) => {
              plan(savedPlace(from), savedPlace(from === 'home' ? 'gym' : 'home'));
            }}
          />
        </section>
      );
    }
    // The stops to choose from come with the route.
    if (!route.data) return null;
    return (
      <section>
        <h2>When to leave</h2>
        <p className="hint">
          Choose your home and gym stops to see your next bus, and whether you can stay onboard at
          Meadowvale. They are saved only on this device.
        </p>
        {canInstallOnApple() && (
          <p className="hint">
            Want this on your Home Screen? Do that first: open the Share menu and choose Add to Home
            Screen. The installed app can&apos;t see stops saved here.
          </p>
        )}
        <button type="button" className="button primary" onClick={edit}>
          Choose stops
        </button>
      </section>
    );
  }

  function renderBuses() {
    if (vehicles.length > 0) return <BusList vehicles={vehicles} onSelect={selectBus} />;
    if (live.error) {
      return (
        <Notice title="Live buses didn't load" onRetry={live.refresh}>
          {live.error.message}
        </Notice>
      );
    }
    if (!live.data) return <Loading title="Looking for buses" />;
    return (
      <Notice title="No buses are reporting right now">
        {branch === 'all'
          ? 'Check the scheduled times below.'
          : 'Choose Both to include the other branch.'}
      </Notice>
    );
  }

  function renderMeadowvale() {
    const terminal = route.data?.terminalStopId;
    if (terminal) return <Departures key={terminal} stopId={terminal} limit={4} now={now} />;
    if (route.error) {
      return (
        <Notice title="The route didn't load" onRetry={route.refresh}>
          {route.error.message}
        </Notice>
      );
    }
    return <Loading title="Loading departures" />;
  }
}

/** The alert that opened the app. See public/sw.js. */
const tappedAlert = () => new URLSearchParams(window.location.search).get('alert');

const busSelection = (id: string | null): Selection | null =>
  id === null ? null : { kind: 'bus', id };

/** Staying onboard carries over to the next ride, and changing buses doesn't. */
function withBoarded(ride: ActiveRide, leg: 0 | 1, boarded: boolean): boolean[] {
  const next = [...ride.boarded];
  next[leg] = boarded;
  if (!boarded && ride.journey.transfer === 'stay_onboard') next[0] = false;
  return next;
}

/** The stop closest to the phone that this bus still has to reach. */
function nearestOf(phone: Position, trip: TripResponse): string | null {
  const [nearest] = trip.stops
    .filter(isLeft)
    .map((stop) => ({ id: stop.id, meters: metersBetween(phone, stop) }))
    .filter(({ meters }) => meters <= NEAR_METERS)
    .sort((a, b) => a.meters - b.meters);
  return nearest?.id ?? null;
}
