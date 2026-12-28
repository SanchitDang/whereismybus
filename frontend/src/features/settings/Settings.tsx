import { PanelHeading } from '../../components/PanelHeading';
import type { PhoneLocation } from '../../hooks/useLocation';
import type { Theme } from '../../services/preferences';

/** The City asks everyone who passes on its data to pass on these terms too. */
const DATA_TERMS_URL = 'https://www.mississauga.ca/file/COM/CityOfMississaugaTermsOfUse.pdf';

const themes: { value: Theme; label: string }[] = [
  { value: 'auto', label: 'Same as phone' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

interface Props {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  location: PhoneLocation;
  onEditPlaces: () => void;
  onClose: () => void;
}

export function Settings({ theme, onTheme, location, onEditPlaces, onClose }: Props) {
  const locationIsOn = location.status !== 'off' && location.status !== 'denied';
  return (
    <section>
      <PanelHeading title="Settings" subtitle="Kept only on this device." onClose={onClose} />
      <h3 id="theme">Colours</h3>
      <div className="choices" role="group" aria-labelledby="theme">
        {themes.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === theme}
            onClick={() => {
              onTheme(value);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <h3>Your location</h3>
      <p className="hint">
        Shows you on the map and notices which bus you are on. It never leaves this phone.
      </p>
      {location.status === 'denied' && <LocationDenied />}
      <button
        type="button"
        className="button"
        onClick={locationIsOn ? location.turnOff : location.turnOn}
      >
        {locationIsOn ? 'Turn off location' : 'Turn on location'}
      </button>
      <h3>Home and gym</h3>
      <button type="button" className="button" onClick={onEditPlaces}>
        Choose stops
      </button>
      <footer>
        <p>Unofficial. Bus data from MiWay, checked every 15 seconds. Times are estimates.</p>
        <a href={DATA_TERMS_URL} target="_blank" rel="noreferrer">
          Terms of use for the City of Mississauga&apos;s data
        </a>
      </footer>
    </section>
  );
}

export function LocationDenied() {
  return (
    <p className="warning">
      Location is blocked, so the app can&apos;t tell when you are on the bus. On an iPhone, allow
      it in Settings, Privacy &amp; Security, Location Services, Safari Websites.
    </p>
  );
}
