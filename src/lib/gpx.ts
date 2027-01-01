import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { Fix } from './geo';
import type { Pt } from './types';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type GpxPoint = Pt & { t?: number };

const round = (n: number, digits: number) => String(Math.round(n * 10 ** digits) / 10 ** digits);
/** What GPS said before the line was made from it, for whoever wants to check that. Other apps skip it. What GPS does not know is left out. */
function gpsTag({ lat, lng, accuracy, speed, speedAccuracy, course, courseAccuracy }: Fix): string {
  const rest = Object.entries({ accuracy, speed, speedAccuracy, course, courseAccuracy }).filter((e): e is [string, number] => (e[1] ?? -1) >= 0);
  return `<extensions><app:gps lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"${rest.map(([key, n]) => ` ${key}="${round(n, 2)}"`).join('')}/></extensions>`;
}

/** `sport`: what other apps call it. `measured`: what GPS said at each point of all segments. */
export function buildGpx(name: string, segs: GpxPoint[][], sport?: string, measured?: Fix[] | null): string {
  let n = 0;
  const body = segs
    .map((seg) => {
      const pts = seg.map((p) => {
        const ele = p.ele === null ? '' : `<ele>${p.ele.toFixed(1)}</ele>`;
        const time = p.t === undefined ? '' : `<time>${new Date(p.t).toISOString()}</time>`;
        const gps = measured ? gpsTag(measured[n++]) : '';
        return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}${time}${gps}</trkpt>`;
      });
      return `    <trkseg>\n${pts.join('\n')}\n    </trkseg>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Hiking App" xmlns="http://www.topografix.com/GPX/1/1"${measured ? ' xmlns:app="urn:hiking-app"' : ''}>
  <trk>
    <name>${escape(name)}</name>${sport ? `\n    <type>${sport}</type>` : ''}
${body}
  </trk>
</gpx>
`;
}

const LIST_TAGS = new Set(['trk', 'trkseg', 'trkpt', 'rte', 'rtept']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (tag) => LIST_TAGS.has(tag),
});

interface RawPoint {
  lat?: string;
  lon?: string;
  ele?: string;
}

function toPoint(raw: RawPoint): Pt | null {
  const lat = parseFloat(raw.lat ?? '');
  const lng = parseFloat(raw.lon ?? '');
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null;
  const ele = parseFloat(raw.ele ?? '');
  return { lat, lng, ele: Number.isFinite(ele) ? ele : null };
}

export function parseGpx(xml: string): { name: string | null; points: Pt[] } {
  const text = xml.replace(/^\uFEFF/, '');
  const gpx = XMLValidator.validate(text) === true ? parser.parse(text).gpx : undefined;
  if (gpx === undefined) throw new Error('This is not a valid GPX file.');

  const tracks = gpx.trk ?? [];
  const routes = gpx.rte ?? [];
  let raw: RawPoint[] = tracks.flatMap((t: any) => (t.trkseg ?? []).flatMap((s: any) => s.trkpt ?? []));
  if (raw.length === 0) raw = routes.flatMap((r: any) => r.rtept ?? []);

  const points = raw.map(toPoint).filter((p): p is Pt => p !== null);
  if (points.length < 2) throw new Error('This GPX file contains no track or route.');

  const name = tracks[0]?.name ?? routes[0]?.name ?? gpx.metadata?.name;
  return { name: typeof name === 'string' && name.trim() ? name.trim() : null, points };
}
