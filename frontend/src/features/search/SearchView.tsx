import { useEffect, useRef, useState } from 'react';

import { Icon, type IconName } from '../../components/Icon';
import { loadRecent, saveRecent } from '../../services/preferences';
import type { SavedPlaces } from '../../services/savedPlaces';
import type { RouteStop } from '../../types/api';
import type { Place } from '../../types/ui';
import { isSamePlace, nearestStopText, placeAt, searchPlaces } from '../../utils/places';
import { useAddresses } from './useAddresses';

export interface Draft {
  from: Place | null;
  to: Place | null;
  /** The field to fill in first. */
  field: 'from' | 'to';
}

interface Props {
  draft: Draft;
  stops: RouteStop[];
  places: SavedPlaces;
  terminalStopId: string | null;
  /** Where the phone is, or `null` while that isn't known. */
  here: Place | null;
  onLocate: () => void;
  /** Returns whether there can be a trip between the two. */
  onPlan: (from: Place, to: Place) => boolean;
  /** Choose the draft's `field` by tapping the map. */
  onPickOnMap: (draft: Draft) => void;
  onOpenStop: (id: string) => void;
  onClose: () => void;
}

interface Suggestion {
  icon: IconName;
  place: Place;
  /** Shown instead of the place's detail. */
  note?: string;
}

/** Fills the screen while someone picks where to start and where to go. */
export function SearchView(props: Props) {
  const { stops, places, terminalStopId, here } = props;
  const { onLocate, onPlan, onPickOnMap, onOpenStop, onClose } = props;
  const [from, setFrom] = useState(props.draft.from);
  const [to, setTo] = useState(props.draft.to);
  const [field, setField] = useState(props.draft.field);
  const [text, setText] = useState('');
  const [recent] = useState(loadRecent);
  const [isTooClose, setIsTooClose] = useState(false);
  const found = useAddresses(text);
  const inputs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  const [fromInput, toInput] = [inputs.from, inputs.to];

  useEffect(() => {
    (field === 'from' ? fromInput : toInput).current?.focus();
  }, [field, fromInput, toInput]);

  // Someone who gives no start means where they are now.
  const start = from ?? here;

  const submit = (nextFrom: Place, nextTo: Place) => {
    const isPossible = onPlan(nextFrom, nextTo);
    setIsTooClose(!isPossible);
    return isPossible;
  };
  const choose = (place: Place) => {
    const [nextFrom, nextTo] = field === 'from' ? [place, to] : [start, place];
    setText('');
    if (!place.here) saveRecent(place);
    if (field === 'from') setFrom(place);
    else setTo(place);
    const ready = nextFrom && nextTo && nextFrom.stopIds.length > 0;
    if (!ready) setField(nextTo ? 'from' : 'to');
    else if (!submit(nextFrom, nextTo)) setField(field === 'from' ? 'to' : 'from');
  };

  const saved: Suggestion[] = [
    { icon: 'home' as const, label: 'Home', stopIds: places.home },
    { icon: 'gym' as const, label: 'Gym', stopIds: places.gym },
  ]
    .filter(({ stopIds }) => stopIds.length > 0)
    .map(({ icon, label, stopIds }) => ({
      icon,
      place: {
        label,
        stopIds,
        detail: stops.find((stop) => stop.id === stopIds[0])?.name ?? 'Saved stop',
      },
    }));
  const terminal: Suggestion[] = terminalStopId
    ? [
        {
          icon: 'bus',
          place: {
            label: 'Meadowvale Town Centre',
            detail: 'Where both branches meet',
            stopIds: [terminalStopId],
          },
        },
      ]
    : [];
  const matches = (suggestion: Suggestion) => {
    const name = `${suggestion.place.label} ${suggestion.place.detail}`.toLowerCase();
    return text
      .toLowerCase()
      .split(/\s+/)
      .every((word) => name.includes(word));
  };
  const other = field === 'from' ? to : from;
  // Only stops still on the route, as schedules change.
  const recents: Suggestion[] = recent
    .map((place) =>
      place.position ? placeAt(place.position, place.label, place.detail, stops) : place,
    )
    .filter(({ stopIds }) => stops.some((stop) => stop.id === stopIds[0]))
    .filter((place) => ![...saved, ...terminal].some((item) => isSamePlace(item.place, place)))
    .map((place) => ({ icon: 'recent', place }));
  const isRecent = (place: Place) =>
    text === '' && recents.some((item) => isSamePlace(item.place, place));
  const suggestions = [
    ...[...saved, ...(text === '' ? recents : []), ...terminal].filter(matches),
    ...searchPlaces(text, stops)
      .filter((place) => terminalStopId === null || !place.stopIds.includes(terminalStopId))
      .filter((place) => !isRecent(place))
      .map((place): Suggestion => ({ icon: 'bus', place })),
    ...found.addresses.map((address): Suggestion => {
      const place = placeAt(address, address.label, address.detail, stops);
      const nearest = nearestStopText(address, stops);
      return {
        icon: 'pin',
        place,
        note: address.detail ? `${address.detail}. ${nearest}` : nearest,
      };
    }),
  ].filter(({ place }) => !isSamePlace(other, place));

  const input = (name: 'from' | 'to', label: string, value: Place | null, hint: string) => (
    <label className="search-field" data-active={field === name}>
      <span>{label}</span>
      <input
        ref={inputs[name]}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={hint}
        value={field === name && text !== '' ? text : field === name ? '' : (value?.label ?? '')}
        onFocus={() => {
          if (field === name) return;
          setField(name);
          setText('');
        }}
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          const first = suggestions.find(({ place }) => place.stopIds.length > 0);
          if (event.key === 'Enter' && text !== '' && first) choose(first.place);
          if (event.key === 'Escape') onClose();
        }}
      />
    </label>
  );

  return (
    <div className="search" role="dialog" aria-label="Plan a trip">
      <div className="search-top">
        <button type="button" className="icon-button" aria-label="Back" onClick={onClose}>
          <Icon name="back" />
        </button>
        <div className="search-fields">
          {input('from', 'From', from, start ? start.label : 'Where from?')}
          {input('to', 'To', to, to && field === 'to' ? to.label : 'Where to?')}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Swap start and end"
          onClick={() => {
            setFrom(to);
            setTo(start);
            setText('');
            if (to && start && start.stopIds.length > 0) submit(to, start);
          }}
        >
          <Icon name="swap" />
        </button>
      </div>
      <ul className="suggestions">
        {isTooClose && (
          <li className="notice" role="alert">
            <p className="notice-title">Those places are too close together</p>
            <p>It&apos;s quicker to walk. Choose another place to take the bus.</p>
          </li>
        )}
        {field === 'from' && text === '' && (
          <li>
            <button
              type="button"
              onClick={() => {
                if (here) choose(here);
                else onLocate();
              }}
            >
              <Icon name="locate" />
              <span>
                <strong>Your location</strong>
                <span>{here ? here.detail : 'Turn on location to use this'}</span>
              </span>
            </button>
          </li>
        )}
        {text === '' && (
          <li>
            <button
              type="button"
              onClick={() => {
                onPickOnMap({ from, to, field });
              }}
            >
              <Icon name="map" />
              <span>
                <strong>Choose on the map</strong>
                <span>Tap any spot</span>
              </span>
            </button>
          </li>
        )}
        {suggestions.map(({ icon, place, note }) => (
          <li key={`${icon} ${place.label} ${place.detail} ${place.stopIds.join()}`}>
            <button
              type="button"
              disabled={place.stopIds.length === 0}
              onClick={() => {
                choose(place);
              }}
            >
              <Icon name={icon} />
              <span>
                <strong>{place.label}</strong>
                <span>{note ?? place.detail}</span>
              </span>
            </button>
            {!place.position &&
              place.stopIds[0] &&
              (icon === 'bus' || icon === 'recent') &&
              place.stopIds[0] !== terminalStopId && (
                <button
                  type="button"
                  className="button"
                  aria-label={`Departures from ${place.label}`}
                  onClick={() => {
                    if (place.stopIds[0]) onOpenStop(place.stopIds[0]);
                  }}
                >
                  Times
                </button>
              )}
          </li>
        ))}
        {found.isLoading && (
          <li className="notice" role="status">
            <p>Looking for addresses…</p>
          </li>
        )}
        {found.problem && (
          <li className="notice" role="status">
            <p>{found.problem} You can still choose a stop, or a spot on the map.</p>
          </li>
        )}
        {suggestions.length === 0 && !found.isLoading && !found.problem && (
          <li className="notice">
            <p className="notice-title">Nothing in Mississauga matches that</p>
            <p>
              Try an address, a place, or the number on a stop&apos;s sign. You can also choose a
              spot on the map.
            </p>
          </li>
        )}
        <li className="notice credit">
          <p>
            What you type is sent to Photon to find addresses. Your location never is. Data ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>{' '}
            contributors.
          </p>
        </li>
      </ul>
    </div>
  );
}
