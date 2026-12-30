import { heightOf, readingAt, type Reading } from '../lib/barometer';
import { takePressures } from './backgroundSession';

/** Points can arrive long after they were measured, and more than once. */
const KEEP = 30 * 60_000;
let readings: Reading[] = [];

/** The height by the barometer at each of these times, or null. Only its changes are right. */
export async function barometerAt(times: number[]): Promise<(number | null)[]> {
  const news = await takePressures().catch(() => []);
  for (let i = 0; i + 1 < news.length; i += 2) readings.push({ t: news[i], height: heightOf(news[i + 1]) });
  const last = readings.at(-1);
  if (last && last.t - readings[0].t > KEEP * 2) readings = readings.filter((r) => last.t - r.t <= KEEP);
  return times.map((t) => readingAt(readings, t));
}
