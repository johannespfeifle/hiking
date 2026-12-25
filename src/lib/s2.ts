/**
 * Google Maps links name a place by two numbers, like 0x47e66e2964e34e2d:0x8ddca9ee380ef7e0. The
 * first is an S2 cell: it stands for a tiny square on the globe, but that square is only near the
 * place: for twelve well-known sights it was 5 m to 2.6 km away, half of them less than 200 m. So a
 * place that is saved with it has to be marked as rough.
 */
const POS_TO_IJ = [[0, 1, 3, 2], [0, 2, 3, 1], [3, 2, 0, 1], [3, 1, 0, 2]];
const POS_TO_ORIENTATION = [1, 0, 0, 3];
const LEVELS = 30;

const project = (s: number) => (s >= 0.5 ? (4 * s * s - 1) / 3 : (1 - 4 * (1 - s) * (1 - s)) / 3);

/** The middle of a cell given as hexadecimal digits, or null if it is none. */
export function cellCentre(hex: string): { lat: number; lng: number } | null {
  if (!/^[0-9a-f]{1,16}$/i.test(hex)) return null;
  const id = BigInt(`0x${hex}`);
  const face = Number(id >> 61n);
  if (id === 0n || face > 5) return null;
  let i = 0;
  let j = 0;
  let orientation = face & 1;
  for (let level = LEVELS - 1; level >= 0; level--) {
    const pos = Number((id >> BigInt(2 * level + 1)) & 3n);
    const ij = POS_TO_IJ[orientation][pos];
    i = i * 2 + (ij >> 1);
    j = j * 2 + (ij & 1);
    orientation ^= POS_TO_ORIENTATION[pos];
  }
  const u = project((i + 0.5) / 2 ** LEVELS);
  const v = project((j + 0.5) / 2 ** LEVELS);
  const [x, y, z] = [[1, u, v], [-u, 1, v], [-u, -v, 1], [-1, -v, -u], [v, -1, -u], [v, u, -1]][face];
  const degrees = 180 / Math.PI;
  return { lat: Math.atan2(z, Math.hypot(x, y)) * degrees, lng: Math.atan2(y, x) * degrees };
}
