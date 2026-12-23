const rad = Math.PI / 180;

/** Sunset on the day of `now`, within a minute or two. Null where the sun does not set. Works offline. */
export function sunset(now: number, lat: number, lng: number): number | null {
  const J1970 = 2440587.5;
  const day = Math.round(now / 86400000 + J1970 - 2451545 - 0.0009 + lng / 360);
  const noon = day + 0.0009 - lng / 360;
  const m = (357.5291 + 0.98560028 * noon) % 360;
  const c = 1.9148 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 0.0003 * Math.sin(3 * m * rad);
  const l = (m + c + 180 + 102.9372) % 360;
  const transit = 2451545 + noon + 0.0053 * Math.sin(m * rad) - 0.0069 * Math.sin(2 * l * rad);
  const decl = Math.asin(Math.sin(l * rad) * Math.sin(23.44 * rad));
  const cos = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl)) / (Math.cos(lat * rad) * Math.cos(decl));
  if (Math.abs(cos) > 1) return null;
  return (transit + Math.acos(cos) / rad / 360 - J1970) * 86400000;
}
