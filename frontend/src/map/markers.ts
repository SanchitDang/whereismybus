import type { Branch, Vehicle } from '../types/api';
import type { Position } from '../types/ui';
import { branchNames, busNumber, motionText } from '../utils/live';

export interface Pin extends Position {
  kind: 'from' | 'to';
  label: string;
}

export const branchColors: Record<'light' | 'dark', Record<Branch, string>> = {
  light: { terragar: '#087f5b', copenhagen: '#2563eb', other: '#52606d' },
  dark: { terragar: '#3ecf9b', copenhagen: '#7ea6ff', other: '#9fb0c0' },
};

const element = (className: string, tag = 'div') => {
  const made = document.createElement(tag);
  made.className = className;
  return made;
};

/** Built from elements, not an HTML string, so feed text can't inject markup. */
export function drawBus(button: HTMLElement, vehicle: Vehicle, selected: boolean) {
  const badge = element('bus-marker', 'span');
  badge.dataset.branch = vehicle.branch;
  badge.dataset.freshness = vehicle.freshness;
  badge.dataset.selected = String(selected);

  if (vehicle.freshness === 'live' && vehicle.motion !== 'stopped' && vehicle.bearing !== null) {
    const arrow = element('bus-marker-arrow', 'span');
    arrow.style.rotate = `${vehicle.bearing}deg`;
    badge.append(arrow);
  } else if (vehicle.motion === 'stopped') {
    badge.append(element('bus-marker-stopped', 'span'));
  }
  badge.append(busNumber(vehicle));
  button.replaceChildren(badge);
  button.setAttribute(
    'aria-label',
    `Bus ${busNumber(vehicle)}, ${branchNames[vehicle.branch]}, ${motionText(vehicle)}`,
  );
}

export function busButton(onClick: () => void): HTMLElement {
  const button = element('bus-button', 'button');
  button.setAttribute('type', 'button');
  button.addEventListener('click', (event) => {
    // The map would treat it as a tap on whatever lies below.
    event.stopPropagation();
    onClick();
  });
  return button;
}

export function labelElement(text: string): HTMLElement {
  const label = element('map-label');
  label.textContent = text;
  return label;
}

/** Where a trip starts or ends, if that is not a stop. */
export function pinElement({ kind, label }: Pin): HTMLElement {
  const pin = element('map-pin');
  pin.dataset.kind = kind;
  pin.setAttribute('role', 'img');
  pin.setAttribute('aria-label', label);
  return pin;
}

export const phoneElement = () => {
  const dot = element('phone-dot');
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', 'Your location');
  return dot;
};

/** A small chevron that points north. The map turns it the way buses travel. */
export function directionImage(color: string, edge: string): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 36;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.beginPath();
  context.moveTo(18, 5);
  context.lineTo(30, 27);
  context.lineTo(18, 21);
  context.lineTo(6, 27);
  context.closePath();
  context.lineJoin = 'round';
  context.lineWidth = 6;
  context.strokeStyle = edge;
  context.stroke();
  context.fillStyle = color;
  context.fill();
  return context.getImageData(0, 0, 36, 36);
}
