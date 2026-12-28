import { useCallback, useEffect, useState } from 'react';

import { loadLocationOn, saveLocationOn } from '../services/preferences';
import type { Fix } from '../types/ui';

export type LocationStatus = 'off' | 'looking' | 'on' | 'denied' | 'unavailable';

export interface PhoneLocation {
  status: LocationStatus;
  /** The last few minutes, oldest first. */
  track: Fix[];
  turnOn: () => void;
  turnOff: () => void;
}

const KEEP_MS = 5 * 60_000;

/** Follows this phone while the app is on screen. Nothing here is ever sent. */
export function useLocation(): PhoneLocation {
  const [wanted, setWanted] = useState(loadLocationOn);
  const [problem, setProblem] = useState<'denied' | 'unavailable' | null>(null);
  const [track, setTrack] = useState<Fix[]>([]);

  useEffect(() => {
    if (!wanted) return;
    let watch: number | null = null;
    const stop = () => {
      if (watch !== null) navigator.geolocation.clearWatch(watch);
      watch = null;
    };
    const start = () => {
      stop();
      watch = navigator.geolocation.watchPosition(
        ({ coords, timestamp }) => {
          setProblem(null);
          saveLocationOn(true);
          const { latitude, longitude, accuracy } = coords;
          setTrack((previous) => [
            ...previous.filter((fix) => timestamp - fix.time < KEEP_MS && fix.time < timestamp),
            { time: timestamp, latitude, longitude, accuracy },
          ]);
        },
        (error) => {
          if (error.code === error.PERMISSION_DENIED) {
            setProblem('denied');
            setWanted(false);
            setTrack([]);
            saveLocationOn(false);
          } else {
            setProblem('unavailable');
          }
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
      );
    };
    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stop();
    };
  }, [wanted]);

  const turnOn = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setProblem('unavailable');
      return;
    }
    setProblem(null);
    setWanted(true);
  }, []);
  const turnOff = useCallback(() => {
    setWanted(false);
    setProblem(null);
    setTrack([]);
    saveLocationOn(false);
  }, []);

  const status = problem ?? (!wanted ? 'off' : track.length === 0 ? 'looking' : 'on');
  return { status, track, turnOn, turnOff };
}
