export type Spot = { lat: number; lng: number };

/** Asks the search of OpenStreetMap, which knows summits, huts and passes. With `near`, only within that many metres. */
export function osmSearchUrl(text: string, near?: Spot & { within: number }): string {
  let area = '';
  if (near) {
    const lat = near.within / 111_200;
    const lng = lat / Math.max(0.05, Math.cos((near.lat * Math.PI) / 180));
    area = `&bounded=1&viewbox=${[near.lng - lng, near.lat + lat, near.lng + lng, near.lat - lat].map((v) => v.toFixed(5)).join(',')}`;
  }
  return `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(text)}${area}`;
}

/** The first hit of an answer, or null. */
export function readOsmHit(answer: unknown): Spot | null {
  const hit = Array.isArray(answer) ? answer[0] : null;
  const spot = { lat: Number(hit?.lat), lng: Number(hit?.lon) };
  return hit && Number.isFinite(spot.lat) && Number.isFinite(spot.lng) ? spot : null;
}
