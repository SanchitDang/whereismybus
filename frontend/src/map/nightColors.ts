import type { Map as GlMap } from 'maplibre-gl';

/** The free dark style is almost black, so streets can't be made out on a phone
 * in the dark. These lift it to match the app's own dark surfaces. */
const COLORS: [RegExp, string][] = [
  [/^background$/, '#1a2530'],
  [/^landuse_residential$/, '#1d2935'],
  [/^(landcover_wood|landuse_park)$/, '#1b3230'],
  [/^(water|waterway)$/, '#10202f'],
  [/^building$/, '#22303d'],
  [/^highway_(path|minor)$/, '#33434f'],
  [/^highway_major_(inner|subtle)$/, '#435667'],
  [/^highway_motorway_(inner|subtle)$/, '#4f6478'],
  [/_casing$/, '#1a2530'],
  [/^highway_name/, '#a3b3c2'],
  [/^place_/, '#c3cfda'],
];

export function lightenNight(map: GlMap) {
  for (const { id, type } of map.getStyle().layers) {
    const color = COLORS.find(([pattern]) => pattern.test(id))?.[1];
    if (color === undefined) continue;
    if (type === 'symbol') {
      map.setPaintProperty(id, 'text-color', color);
      map.setPaintProperty(id, 'text-halo-color', '#18222d');
    } else if (type === 'background') map.setPaintProperty(id, 'background-color', color);
    else if (type === 'fill') map.setPaintProperty(id, 'fill-color', color);
    else if (type === 'line') map.setPaintProperty(id, 'line-color', color);
  }
}
