# Architecture

```text
MiWay static GTFS ----> Route 90 extract ---> static snapshot --+
                                                                +--> domain --> HTTP API --> React app
MiWay realtime feeds -> decoder ------------> live cache -------+
```

## Principles

1. **Never mislead.** Stale, missing and estimated data are labelled as such.
2. **The domain is plain Rust.** It knows nothing about Axum, HTTP or the system clock; the current time is passed in.
3. **Missing data is explicit.** Use `Option`, `Result` and enums, not empty strings or zero.
4. **Keep it small.** Add infrastructure only for a real need.

## Backend layout

```text
backend/
├── src/
│   ├── main.rs      start-up only
│   ├── lib.rs       builds the application
│   ├── config.rs    environment variables
│   ├── error.rs     application errors
│   ├── api/         routes, handlers, response types
│   ├── domain/      calendar, blocks, geometry, progress, ETA, journeys, alerts
│   ├── gtfs/        static parsing, realtime decoding
│   └── services/    MiWay client, static store, live cache, alerts, push
└── tests/fixtures/
```

`domain` depends on no other module. Handlers stay thin: read the request, call a service, return a response.

## Frontend layout

```text
frontend/src/
├── App.tsx       page layout, and which view is open
├── components/   shared pieces, such as the search bar and the swiping panel
├── features/     buses, stops, journeys, search, the ride under way, alerts and settings
├── hooks/        polling, the clock, location, theme and saved places, alerts
├── map/          MapLibre map, markers and what the map looks at
├── services/     API calls, and storage of saved places
├── types/        API response types
└── utils/        time, freshness, places, ride progress and onboard detection
```

- Data refreshes 15 seconds after each answer, pauses in the background and catches up on return.
- The app ages positions itself, using the limits sent by the API. A phone that loses its connection therefore marks buses stale and then removes them.
- Every stop can also be reached through a list, so the map is never the only way.
- A small service worker, `public/sw.js`, lets the installed app open without a connection and shows alerts. It keeps only the app's own files, never bus data or map tiles.
- During development, Vite forwards `/api` to the backend. In production, `VITE_API_URL` holds the backend's address.

### Map

MapLibre draws free OpenFreeMap tiles, which need no key and have a light and a dark style. If they can't load, the route, stops and buses still show on a plain background. MapLibre's worker is a real file because the site's security policy blocks generated ones.

### Location and rides

- The phone's location is asked for only after a tap. It is used on the device and never sent: a trip "from here" sends only the IDs of nearby stops, and alerts send only the minutes to walk. The same goes for addresses and spots chosen on the map, except that [Photon](#trips-between-any-two-places) sees the text typed into the search.
- **Being onboard** is judged from both paths. A bus report is often half a minute old, so it is compared with where the phone was at that same moment. The phone is on the bus if at least two reports in a row match within 50 m plus the reading's accuracy, over 200 m or more. Standing beside a bus is not enough. It takes about a minute, and there is always a button for it.
- `rideState` in `utils/ride.ts` turns the live trip into one phase: waiting, missed, riding or arrived. Stops left are counted only from live data. When the bus leaves the stop and the phone can't tell, the app asks.
- `Itinerary` draws a journey both before and during the ride. Under way it takes its times from the live trips and marks where the traveller is.
- The ride is kept in `localStorage` for up to three hours, because phones close apps in the background.

### Trips between any two places

- A trip can start and end at a stop, an address, a spot tapped on the map or the phone's location.
- Addresses come from [Photon](https://photon.komoot.io), a free search of OpenStreetMap that needs no key. The browser asks it directly, after a pause in typing. It gets the text, and never the phone's location or the choice made. It promises no uptime, so stops and the map work without it.
- `utils/places.ts` finds the stops within 800 m of a place. If there are none, it takes those up to 400 m beyond the nearest, within 2.5 km. A stop near both ends goes to the closer one.
- The nearest stop isn't always best: on a loop, its bus may go the long way round. Only the server knows the times, and only the device knows the places. So with `choices=true` the server lists every stop that would do for each bus, and `utils/fit.ts` picks. It counts a minute of walking as three on the bus.
- Walks are estimates from the straight line, drawn as dots, with a link to real walking directions.

### Alerts

A phone stops an app soon after it is locked, so the server follows the bus and sends notifications through the browser's push service (Web Push).

| Alert | When |
|---|---|
| Leave now | Two minutes before the walk has to start, by the live time |
| Early, late or back on time | The lateness changed by two minutes or more since they last heard, in the 45 minutes before the bus |
| Cancelled | Once |
| 3 stops left | On a started trip |
| Get off, or change buses, at the next stop | One stop before. Two, if the bus is under a minute away, because reports can be older than the gap between stops |
| Your stop may be close | Two minutes before the expected arrival, when there is no live position |

- `domain/alerts.rs` decides what to say, and remembers what it has said. `services/alerts.rs` asks it every 15 seconds. `services/push.rs` encrypts and sends.
- The list is only in memory. Before a normal stop, the server tells everyone that their alerts have ended. The app sends its list again every minute while it is open, which restores them.
- The signing key is made at start-up, so there is no secret to keep. A subscription belongs to one key, so the app subscribes again when the key changes.
- The server sends only to the push services of Apple, Google, Mozilla and Microsoft. Otherwise anyone could make it call any address.
- An alert that can't be delivered within three minutes is dropped, because old news about a bus misleads.
- A reminder becomes a trip when it is started, under the same ID. Tapping an alert does that too.
- iPhones allow this only in the app installed on the Home Screen.

## Static data

- The full schedule is about 98 MB unzipped, while Route 90 needs about 4,600 stop times. A small extract, `backend/data/route90.json`, is built into the server, so start-up doesn't depend on MiWay.
- The server checks for a new schedule with `ETag` at start-up and every 6 hours, or after 15 minutes if a check fails. It validates new data, then replaces the whole snapshot. If anything fails, it keeps the old one.
- A new schedule that doesn't cover today yet is not used until it does, or until the current one runs out.
- An unknown Route 90 trip in the live feed triggers an early check, with a minimum interval between checks.

## Live data

- MiWay publishes about every 15 seconds. Responses are cached for about 10 seconds, and simultaneous requests share one download.
- Data is fetched on demand. The server asks by itself only while someone has [alerts](#alerts) set for a bus within the next 75 minutes.
- Recent positions are kept in memory to detect movement. Losing them on a restart is acceptable.

Starting freshness limits, set by `LIVE_MAX_AGE_SECONDS` and `STALE_MAX_AGE_SECONDS`:

| Age of report | Treatment |
|---|---|
| Up to 90 seconds | Live |
| 90 seconds to 5 minutes | Stale, and labelled |
| Over 5 minutes | Hidden |

## ETA

Use the first source that can be trusted:

1. A fresh TripUpdates prediction, unless it [leaps ahead](DOMAIN.md#live-feeds) on the way to the stop.
2. The bus's place along the trip's own shape, assuming that the rest of the way takes as long as scheduled.
3. If the bus is still on its previous trip, its estimated arrival at Meadowvale. It leaves on time if it can, and otherwise runs late by the difference.
4. The scheduled time, with no estimate.

Where the bus is decides whether it has passed a stop, even if a prediction says otherwise. Every estimate is sent with its source and shown beside the scheduled time.

Recent speed is not used. In a recording of 223 trips across the fleet, for stops 10 to 25 minutes away, the scheduled pace was typically wrong by 86 seconds, MiWay's predictions by 100, and recent speed by 238, because speed misleads whenever a bus waits at a light.

## API

| Endpoint | Purpose |
|---|---|
| `GET /api/health/live` | The process is running. Used by Render |
| `GET /api/health` | Schedule and feed health; 503 on a real fault. Live feeds count only while buses are scheduled to run. Used by the uptime monitor |
| `GET /api/v1/routes/90` | Branches, shapes and stops. `heading` is the compass direction buses leave a stop in, or `null` if they differ |
| `GET /api/v1/routes/90/vehicles` | Live buses with freshness |
| `GET /api/v1/stops/{id}/departures?date=&limit=` | Departures for the rest of today, or the whole of `date`, with predictions and the matching bus |
| `GET /api/v1/journeys?from=4531&to=2208,2281` | Journeys between sets of up to 60 stops. `choices=true` adds `boardChoices` and `alightChoices`, every stop that would do, and keeps journeys that only the walks could rule out |
| `GET /api/v1/trips/{id}` | Stop times for today or the next date it runs, with estimates, each stop's `status` and the bus now running it, and the same bus's trips before and after |
| `GET /api/v1/alerts/key` | The key that a browser needs to subscribe |
| `PUT /api/v1/alerts/{id}` | Sets or updates the alerts of one trip. The app makes up the ID |
| `DELETE /api/v1/alerts/{id}` | Ends them |

- Health is split so that a MiWay outage raises an alert without Render restarting a working server. Having no buses in service is not a fault.
- Times are ISO 8601 with a UTC offset.
- Departures always return 200 for a known stop. `serviceStatus` explains an empty list, and `nextServiceDate` gives the next later date with a departure from that stop, if known:

| `serviceStatus` | Meaning |
|---|---|
| `scheduled` | There are departures |
| `ended` | Today's last bus has left |
| `no_service` | Nothing is scheduled from this stop on that date |
| `unknown` | The date is outside the published schedule |

- Each departure has a `status`:

| `status` | Meaning |
|---|---|
| `scheduled` | Only the schedule is known |
| `predicted` | `predictedDeparture` holds an estimate, and `estimateSource` says where it is from: `miway`, `position` or `previous_trip` |
| `due` | Expected at any moment, or just leaving |
| `departed` | Already left. Listed only when a `date` was given |
| `canceled` | The trip is cancelled or will skip this stop |

- A journey has one ride, or two that meet at Meadowvale. `transfer` is `none`, `stay_onboard` or `change_buses`. `stay_onboard` appears only when the [block rules](DOMAIN.md#same-bus-transfers) confirm it.
- A change of buses allows at least two minutes, using live times. A journey is left out if a later one arrives just as early, unless that would mean changing buses instead of staying onboard.
- A late bus stays listed after its scheduled time while a prediction supports it, for up to an hour.
- The vehicles endpoint returns 503 `LIVE_UNAVAILABLE` when there is no recent live data. An empty list means that the feed works but no bus is reporting.
- Errors share one format:

```json
{ "error": { "code": "FEED_TIMEOUT", "message": "MiWay did not respond in time.", "retryable": true } }
```

## Branches and deployment

```text
work --> dev --> pull request --> main --> Render (backend)
                                      \-> Vercel (frontend)
```

| Branch | Purpose | Deploys to production |
|---|---|---|
| `dev` | All development | No |
| `main` | Released code only | Yes, automatically |

- **Checks:** GitHub Actions runs formatting, linting, tests, builds and a secret scan on pushes to `dev` and on pull requests to `main`. `main` accepts only pull requests whose checks pass.
- **Backend:** Render watches `main` and builds `backend/Dockerfile`, a multi-stage build that ships only the compiled server and the Route 90 data. `/api/health/live` must respond before the new version takes traffic.
- **Frontend:** Vercel watches `main` with `frontend/` as its root directory and builds the Vite app. It needs no Docker image.
- **Scope:** each host deploys only when its own part of the repository changes.
- **Secrets:** the hosts' own GitHub integrations do the deploying, so no deploy tokens are stored in this repository or its workflows.
- **Compatibility:** the two hosts finish at different times, so an API change must keep working with the previous frontend.
- **Rollback:** redeploy the previous version from the host's dashboard, then revert the change through `dev`.

The [deployment guide](DEPLOYMENT.md) has the steps. [PHASES.md](PHASES.md) shows which are done.

## Privacy and security

- Saved places live only in the browser. The API receives stop IDs, never labels such as "Home", and query strings are not logged.
- While alerts are on, the server holds the trip's stops and times, the minutes to walk and the browser's push address. They stay in memory, are never logged, and are dropped when the trip ends.
- No secrets are needed today. Any future secret belongs in the host's environment settings.
- The app talks to the backend directly, not through Vercel, so one host fewer sees the stop IDs.
- `frontend/vercel.json` sets a content security policy: scripts only from the app itself, and connections only to Render, the map and the address search.
- CORS allows only configured origins, and no public endpoint can force a schedule download.
