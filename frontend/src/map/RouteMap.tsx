import 'maplibre-gl/dist/maplibre-gl.css';

import type { Feature, FeatureCollection, Point } from 'geojson';
import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as GlMap,
  Marker,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';

import type { RouteResponse, Vehicle } from '../types/api';
import type { BranchChoice, Fix, Position, Selection } from '../types/ui';
import {
  branchColors,
  busButton,
  directionImage,
  drawBus,
  type Pin,
  labelElement,
  phoneElement,
  pinElement,
} from './markers';
import { lightenNight } from './nightColors';

// A real file, because the security policy blocks workers made from text.
setWorkerUrl(workerUrl);

/** Where to look. The map moves only when `key` changes. */
export interface Camera {
  key: string;
  points: Position[];
}

/** Space covered by the search bar and the sheet, in pixels. */
export interface Covered {
  top: number;
  bottom: number;
  left: number;
}

interface Props {
  route: RouteResponse | null;
  vehicles: Vehicle[];
  branch: BranchChoice;
  selection: Selection | null;
  /** Lines to draw stronger than the others. */
  highlightedShapeIds: readonly string[];
  /** Stops that matter now, with a label for some. */
  markedStops: ReadonlyMap<string, string | null>;
  /** When given, only these stops stand out: the ones left on a ride. */
  stopsAhead: ReadonlySet<string> | null;
  /** Places that aren't stops. */
  pins: readonly Pin[];
  /** Ways to walk, as straight lines: the real paths aren't known. */
  walks: readonly (readonly [Position, Position])[];
  phone: Fix | null;
  isDark: boolean;
  camera: Camera | null;
  /** Kept in view as it moves. */
  follow: Position | null;
  covered: Covered;
  onSelect: (selection: Selection) => void;
  /** Someone moved the map by hand. */
  onExplore: () => void;
  /** When given, a tap anywhere chooses that spot and nothing else. */
  onPickSpot: ((spot: Position) => void) | null;
}

const MEADOWVALE: [number, number] = [-79.7705, 43.5865];
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/bright',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
/** Room for labels, the location button and the map's credits. */
const MARGIN = { top: 48, bottom: 64, left: 40, right: 56 };
const at = ({ latitude, longitude }: Position): [number, number] => [longitude, latitude];

const blankStyle = (isDark: boolean) => ({
  version: 8 as const,
  sources: {},
  layers: [
    {
      id: 'background',
      type: 'background' as const,
      paint: { 'background-color': isDark ? '#1b2338' : '#eef2f5' },
    },
  ],
});

const collection = (features: Feature[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features,
});

/**
 * MapLibre manages its own elements outside React. Each effect below copies one
 * kind of data into the map.
 */
export function RouteMap(props: Props) {
  const { route, vehicles, branch, selection, highlightedShapeIds, markedStops, stopsAhead } =
    props;
  const { pins, walks, phone, isDark, camera, follow, covered } = props;
  const { onSelect, onExplore, onPickSpot } = props;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GlMap | null>(null);
  const busMarkers = useRef(new Map<string, Marker>());
  const phoneMarker = useRef<Marker | null>(null);
  /** Counts loaded styles. A new style starts without our lines and stops. */
  const [drawn, setDrawn] = useState(0);
  const latest = useRef({ onSelect, onExplore, onPickSpot, covered });

  useEffect(() => {
    latest.current = { onSelect, onExplore, onPickSpot, covered };
  }, [onSelect, onExplore, onPickSpot, covered]);

  useEffect(() => {
    if (!container.current) return;
    const markers = busMarkers.current;
    const map = new GlMap({
      container: container.current,
      center: MEADOWVALE,
      zoom: 12.5,
      minZoom: 9,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new AttributionControl({ compact: false }), 'bottom-left');
    mapRef.current = map;

    map.on('click', ({ point, lngLat }) => {
      if (latest.current.onPickSpot) {
        latest.current.onPickSpot({ latitude: lngLat.lat, longitude: lngLat.lng });
        return;
      }
      if (!map.getLayer('stops')) return;
      // Small dots still react to a finger that lands near them.
      const REACH = 14;
      const [nearest] = map
        .queryRenderedFeatures(
          [
            [point.x - REACH, point.y - REACH],
            [point.x + REACH, point.y + REACH],
          ],
          { layers: ['stops'] },
        )
        .map((feature) => {
          const [longitude = 0, latitude = 0] = (feature.geometry as Point).coordinates;
          const place = map.project([longitude, latitude]);
          return {
            id: String(feature.properties.id),
            distance: Math.hypot(place.x - point.x, place.y - point.y),
          };
        })
        .sort((a, b) => a.distance - b.distance);
      if (nearest) latest.current.onSelect({ kind: 'stop', id: nearest.id });
    });
    map.on('dragstart', () => {
      latest.current.onExplore();
    });
    return () => {
      markers.clear();
      phoneMarker.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const url = isDark ? STYLES.dark : STYLES.light;
    let loaded = false;
    let isBlank = false;
    const onLoad = () => {
      loaded = true;
      if (isDark) lightenNight(map);
      addLayers(map, isDark);
      setDrawn((count) => count + 1);
    };
    // Without a connection the route still shows, on a plain background.
    const onError = () => {
      if (loaded || map.isStyleLoaded()) return;
      loaded = true;
      isBlank = true;
      map.setStyle(blankStyle(isDark), { diff: false });
    };
    const onOnline = () => {
      if (!isBlank) return;
      isBlank = false;
      loaded = false;
      map.setStyle(url, { diff: false });
    };
    map.on('style.load', onLoad);
    map.on('error', onError);
    window.addEventListener('online', onOnline);
    map.setStyle(url, { diff: false });
    return () => {
      window.removeEventListener('online', onOnline);
      map.off('style.load', onLoad);
      map.off('error', onError);
    };
  }, [isDark]);

  const selectedStopId = selection?.kind === 'stop' ? selection.id : null;
  const selectedBusId = selection?.kind === 'bus' ? selection.id : null;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route || drawn === 0) return;
    const colors = branchColors[isDark ? 'dark' : 'light'];
    const highlights = highlightedShapeIds.length > 0;

    const lines = route.shapes
      .filter(
        (shape) =>
          branch === 'all' || shape.branch === branch || highlightedShapeIds.includes(shape.id),
      )
      .map((shape): Feature => {
        const strong = highlightedShapeIds.includes(shape.id);
        return {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: shape.points.map(([latitude, longitude]) => [longitude, latitude]),
          },
          properties: {
            color: colors[shape.branch],
            width: strong ? 7 : 4.5,
            opacity: !highlights || strong ? 0.9 : 0.2,
            order: strong ? 1 : 0,
          },
        };
      });
    void map.getSource<GeoJSONSource>('lines')?.setData(collection(lines));

    const ink = isDark ? '#e8eef4' : '#102a43';
    const surface = isDark ? '#131418' : '#ffffff';
    const stops = route.stops
      .filter(
        (stop) =>
          branch === 'all' ||
          stop.branches.includes(branch) ||
          stop.id === selectedStopId ||
          markedStops.has(stop.id),
      )
      .map((stop): Feature => {
        const terminal = stop.id === route.terminalStopId;
        const selected = stop.id === selectedStopId;
        const marked = markedStops.has(stop.id);
        const strong = selected || marked;
        const quiet = stopsAhead !== null && !stopsAhead.has(stop.id) && !strong;
        const color = terminal || strong ? ink : colors[stop.branches[0] ?? 'other'];
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: at(stop) },
          properties: {
            id: stop.id,
            name: stop.name,
            radius: selected ? 10 : terminal || marked ? 8 : quiet ? 3 : 5,
            color,
            fill: terminal && !selected ? color : surface,
            width: strong ? 4 : 2,
            opacity: quiet ? 0.45 : 1,
            heading: stop.heading ?? 0,
            // Always shown where it matters, and for others when zoomed in.
            directed: stop.heading !== null && strong ? 1 : 0,
            named: stopsAhead?.has(stop.id) === true,
            hasHeading: stop.heading !== null,
            order: selected ? 3 : terminal ? 2 : marked ? 1 : 0,
          },
        };
      });
    void map.getSource<GeoJSONSource>('stops')?.setData(collection(stops));

    const labels = route.stops.flatMap((stop) => {
      const text =
        markedStops.get(stop.id) ?? (stop.id === route.terminalStopId ? 'Meadowvale' : null);
      return text === null
        ? []
        : [
            new Marker({ element: labelElement(text), anchor: 'top', offset: [0, 12] })
              .setLngLat(at(stop))
              .addTo(map),
          ];
    });
    return () => {
      labels.forEach((label) => label.remove());
    };
  }, [route, branch, highlightedShapeIds, markedStops, stopsAhead, selectedStopId, isDark, drawn]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = busMarkers.current;
    const shown = new Set(vehicles.map((vehicle) => vehicle.id));
    for (const [id, marker] of markers) {
      if (shown.has(id)) continue;
      marker.remove();
      markers.delete(id);
    }
    for (const vehicle of vehicles) {
      let marker = markers.get(vehicle.id);
      if (!marker) {
        const button = busButton(() => {
          if (latest.current.onPickSpot === null) {
            latest.current.onSelect({ kind: 'bus', id: vehicle.id });
          }
        });
        marker = new Marker({ element: button });
        markers.set(vehicle.id, marker);
      }
      marker.setLngLat(at(vehicle)).addTo(map);
      drawBus(marker.getElement(), vehicle, vehicle.id === selectedBusId);
    }
  }, [vehicles, selectedBusId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!phone) {
      phoneMarker.current?.remove();
      phoneMarker.current = null;
      return;
    }
    phoneMarker.current ??= new Marker({ element: phoneElement() });
    phoneMarker.current.setLngLat(at(phone)).addTo(map);
  }, [phone]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = pins.map((pin) =>
      new Marker({ element: pinElement(pin), anchor: 'bottom' }).setLngLat(at(pin)).addTo(map),
    );
    return () => {
      markers.forEach((marker) => marker.remove());
    };
  }, [pins]);

  useEffect(() => {
    if (drawn === 0) return;
    const lines = walks.map((ends): Feature => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: ends.map(at) },
      properties: {},
    }));
    void mapRef.current?.getSource<GeoJSONSource>('walks')?.setData(collection(lines));
  }, [walks, drawn]);

  // Move only when something new is chosen, never on a refresh: that would pull
  // the map away from someone who is exploring it.
  const cameraKey = camera?.key ?? null;
  const cameraRef = useRef(camera);
  useEffect(() => {
    cameraRef.current = camera;
  }, [camera]);
  useEffect(() => {
    const map = mapRef.current;
    const points = cameraRef.current?.points ?? [];
    const [first] = points;
    if (!map || cameraKey === null || !first) return;
    const bounds = points.reduce((all, point) => all.extend(at(point)), new LngLatBounds());
    map.fitBounds(bounds, {
      padding: padding(latest.current.covered),
      maxZoom: 15.5,
      duration: 600,
    });
  }, [cameraKey]);

  const followed = follow ? `${follow.latitude},${follow.longitude}` : null;
  useEffect(() => {
    if (followed === null) return;
    const [latitude = 0, longitude = 0] = followed.split(',').map(Number);
    const map = mapRef.current;
    map?.easeTo({
      center: [longitude, latitude],
      zoom: Math.max(map.getZoom(), 14.5),
      padding: padding(latest.current.covered),
      duration: 800,
    });
  }, [followed]);

  return <div ref={container} className="map" role="region" aria-label="Map of Route 90" />;
}

const padding = ({ top, bottom, left }: Covered) => ({
  top: top + MARGIN.top,
  bottom: bottom + MARGIN.bottom,
  left: left + MARGIN.left,
  right: MARGIN.right,
});

function addLayers(map: GlMap, isDark: boolean) {
  if (map.getSource('lines')) return;
  const empty = { type: 'geojson' as const, data: collection([]) };
  map.addSource('lines', empty);
  map.addSource('stops', empty);
  map.addSource('walks', empty);
  map.addLayer({
    id: 'lines',
    type: 'line',
    source: 'lines',
    layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'order'] },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['get', 'width'],
      'line-opacity': ['get', 'opacity'],
    },
  });
  map.addLayer({
    id: 'walks',
    type: 'line',
    source: 'walks',
    layout: { 'line-cap': 'round' },
    paint: {
      'line-color': isDark ? '#8ab4f8' : '#1a73e8',
      'line-width': 5,
      // Dots, as a walk has no line of its own.
      'line-dasharray': [0, 1.8],
    },
  });
  map.addLayer({
    id: 'stops',
    type: 'circle',
    source: 'stops',
    layout: { 'circle-sort-key': ['get', 'order'] },
    paint: {
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['zoom'],
        12,
        ['*', 0.6, ['get', 'radius']],
        15,
        ['get', 'radius'],
      ],
      'circle-color': ['get', 'fill'],
      'circle-opacity': ['get', 'opacity'],
      'circle-stroke-color': ['get', 'color'],
      'circle-stroke-opacity': ['get', 'opacity'],
      'circle-stroke-width': ['get', 'width'],
    },
  });

  const image = directionImage(isDark ? '#e8eef4' : '#102a43', isDark ? '#131418' : '#ffffff');
  if (image) {
    map.addImage('direction', image, { pixelRatio: 2 });
    // The arrow sits on the side of the stop that buses leave towards.
    const arrow = {
      type: 'symbol' as const,
      source: 'stops',
      layout: {
        'icon-image': 'direction',
        'icon-rotate': ['get', 'heading'] as ['get', string],
        'icon-rotation-alignment': 'map' as const,
        'icon-offset': [0, -20] as [number, number],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    };
    map.addLayer({ ...arrow, id: 'marked-directions', filter: ['==', ['get', 'directed'], 1] });
    map.addLayer({
      ...arrow,
      id: 'directions',
      minzoom: 15,
      filter: ['all', ['get', 'hasHeading'], ['==', ['get', 'directed'], 0]],
      layout: { ...arrow.layout, 'icon-size': 0.75 },
    });
  }
  // The plain background has no lettering to draw names with.
  if (map.getStyle().glyphs) {
    map.addLayer({
      id: 'stop-names',
      type: 'symbol',
      source: 'stops',
      minzoom: 15.5,
      filter: ['!', ['get', 'named']],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-anchor': 'left',
        'text-offset': [1.1, 0],
        'text-max-width': 9,
      },
      paint: {
        'text-color': isDark ? '#e8eef4' : '#102a43',
        'text-halo-color': isDark ? '#131418' : '#ffffff',
        'text-halo-width': 1.5,
      },
    });
    map.addLayer({
      id: 'ride-names',
      type: 'symbol',
      source: 'stops',
      minzoom: 12.5,
      filter: ['get', 'named'],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-variable-anchor': ['left', 'right'],
        'text-radial-offset': 1.1,
        'text-justify': 'auto',
        'text-max-width': 9,
      },
      paint: {
        'text-color': isDark ? '#e8eef4' : '#102a43',
        'text-halo-color': isDark ? '#131418' : '#ffffff',
        'text-halo-width': 1.5,
      },
    });
  }
}
