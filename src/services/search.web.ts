type Spot = { lat: number; lng: number };

/** Browsers have no search of their own, so this asks OpenStreetMap. With `near`, only within that many metres. */
export async function findPlace(text: string, near?: Spot & { within: number }): Promise<Spot | null> {
  let area = '';
  if (near) {
    const lat = near.within / 111_200;
    const lng = lat / Math.max(0.05, Math.cos((near.lat * Math.PI) / 180));
    area = `&bounded=1&viewbox=${[near.lng - lng, near.lat + lat, near.lng + lng, near.lat - lat].map((v) => v.toFixed(5)).join(',')}`;
  }
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(text)}${area}`);
  if (!res.ok) throw new Error('The search service did not answer. Try again later.');
  const [hit] = await res.json();
  return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
}
