import { useEffect, useRef, useState } from 'react';

import { Icon, type IconName } from '../../components/Icon';
import { loadRecent, saveRecent } from '../../services/preferences';
import type { SavedPlaces } from '../../services/savedPlaces';
import type { RouteStop } from '../../types/api';
import type { Place } from '../../types/ui';
import { searchPlaces } from '../../utils/places';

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
  onPlan: (from: Place, to: Place) => void;
  onOpenStop: (id: string) => void;
  onClose: () => void;
}

interface Suggestion {
  icon: IconName;
  place: Place;
}

/** Fills the screen while someone picks where to start and where to go. */
export function SearchView(props: Props) {
  const { stops, places, terminalStopId, here, onLocate, onPlan, onOpenStop, onClose } = props;
  const [from, setFrom] = useState(props.draft.from);
  const [to, setTo] = useState(props.draft.to);
  const [field, setField] = useState(props.draft.field);
  const [text, setText] = useState('');
  const [recent] = useState(loadRecent);
  const inputs = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  const [fromInput, toInput] = [inputs.from, inputs.to];

  useEffect(() => {
    (field === 'from' ? fromInput : toInput).current?.focus();
  }, [field, fromInput, toInput]);

  // Someone who gives no start means where they are now.
  const start = from ?? here;
  const samePlace = (a: Place | null, b: Place) =>
    a !== null && a.stopIds.some((id) => b.stopIds.includes(id));

  const choose = (place: Place) => {
    const [nextFrom, nextTo] = field === 'from' ? [place, to] : [start, place];
    setText('');
    if (!place.here) saveRecent(place);
    if (field === 'from') setFrom(place);
    else setTo(place);
    const ready = nextFrom && nextTo && nextFrom.stopIds.length > 0;
    if (!ready) setField(nextTo ? 'from' : 'to');
    // Two places close together share stops. Each stop belongs to the end that
    // was picked by name, not to a location that merely lies near it.
    else if (samePlace(nextFrom, nextTo)) {
      const rest = nextFrom.stopIds.filter((id) => !nextTo.stopIds.includes(id));
      if (nextFrom.here && rest.length > 0) onPlan({ ...nextFrom, stopIds: rest }, nextTo);
      else setField('from');
    } else onPlan(nextFrom, nextTo);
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
          icon: 'stop',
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
    .filter(({ stopIds }) => stops.some((stop) => stop.id === stopIds[0]))
    .filter((place) => ![...saved, ...terminal].some((item) => samePlace(item.place, place)))
    .map((place) => ({ icon: 'recent', place }));
  const isRecent = (place: Place) =>
    text === '' && recents.some((item) => samePlace(item.place, place));
  const suggestions = [
    ...[...saved, ...(text === '' ? recents : []), ...terminal].filter(matches),
    ...searchPlaces(text, stops)
      .filter((place) => terminalStopId === null || !place.stopIds.includes(terminalStopId))
      .filter((place) => !isRecent(place))
      .map((place): Suggestion => ({ icon: 'stop', place })),
  ].filter(({ place }) => !samePlace(other, place));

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
          const [first] = suggestions;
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
            if (to && start && start.stopIds.length > 0) onPlan(to, start);
          }}
        >
          <Icon name="swap" />
        </button>
      </div>
      <ul className="suggestions">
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
        {suggestions.map(({ icon, place }) => (
          <li key={`${place.label} ${place.stopIds.join()}`}>
            <button
              type="button"
              onClick={() => {
                choose(place);
              }}
            >
              <Icon name={icon} />
              <span>
                <strong>{place.label}</strong>
                <span>{place.detail}</span>
              </span>
            </button>
            {place.stopIds[0] &&
              (icon === 'stop' || icon === 'recent') &&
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
        {suggestions.length === 0 && (
          <li className="notice">
            <p className="notice-title">No Route 90 stop matches that</p>
            <p>
              Try a street name or the number on the stop&apos;s sign. Addresses don&apos;t work.
            </p>
          </li>
        )}
      </ul>
    </div>
  );
}
