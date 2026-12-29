const PATHS = {
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 21 21',
  back: 'M20 12H5M11 5l-7 7 7 7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  locate: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM12 2v3M12 19v3M2 12h3M19 12h3',
  swap: 'M8 4v15M4 15l4 4 4-4M16 20V5M12 9l4-4 4 4',
  home: 'M4 11.5 12 4l8 7.5M6.5 10v9.5h11V10',
  gym: 'M6 8v8M3.5 10v4M18 8v8M20.5 10v4M6 12h12',
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 3v4.5h-4.5',
  stop: 'M12 21s6.5-6 6.5-11a6.5 6.5 0 1 0-13 0c0 5 6.5 11 6.5 11ZM12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
  close: 'M6 6l12 12M18 6 6 18',
  expand: 'M6 9l6 6 6-6',
  next: 'M9 6l6 6-6 6',
  bus: 'M5 16V6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.500V16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1ZM5 11.500h14M7.5 17v2.500M16.5 17v2.500M8.5 14.300h.01M15.5 14.300h.01',
  walk: 'M13 5.200h.01M12.5 9 9.5 11v3M12.5 9l1 5-3.5 6M13.5 14l2.5 6M12.7 10.500l3.8 2',
  map: 'M9 4 4 6v14l5-2 6 2 5-2V4l-5 2ZM9 4v14M15 6v14',
  recent: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 8v4.500l3 1.8',
  bell: 'M6 16.500V11a6 6 0 1 1 12 0v5.500l1.500 1.500h-15L6 16.500ZM10 20.500h4',
  direction: 'M12 3 19 20l-7-4-7 4Z',
};

export type IconName = keyof typeof PATHS;

/** Decoration only: the button or text around it carries the meaning. */
export function Icon({ name, turn }: { name: IconName; turn?: number }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={turn === undefined ? undefined : { rotate: `${turn}deg` }}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
