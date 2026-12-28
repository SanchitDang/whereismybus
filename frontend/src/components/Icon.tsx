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
