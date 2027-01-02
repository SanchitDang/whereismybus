interface Place {
  latitude: number;
  longitude: number;
}

export const placeUrl = ({ latitude, longitude }: Place) =>
  `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;

/** `from` of `null` starts where the phone is. */
export const walkingUrl = (place: Place, from: Place | null = null) =>
  `${directionsUrl(place)}&travelmode=walking${from ? `&origin=${from.latitude},${from.longitude}` : ''}`;

export const directionsUrl = ({ latitude, longitude }: Place) =>
  `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
