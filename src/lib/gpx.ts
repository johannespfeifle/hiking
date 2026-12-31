import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { Pt } from './types';

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type GpxPoint = Pt & { t?: number };

/** `sport`: what other apps call it. */
export function buildGpx(name: string, segs: GpxPoint[][], sport?: string): string {
  const body = segs
    .map((seg) => {
      const pts = seg.map((p) => {
        const ele = p.ele === null ? '' : `<ele>${p.ele.toFixed(1)}</ele>`;
        const time = p.t === undefined ? '' : `<time>${new Date(p.t).toISOString()}</time>`;
        return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}${time}</trkpt>`;
      });
      return `    <trkseg>\n${pts.join('\n')}\n    </trkseg>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Hiking App" xmlns="http://www.topografix.com/GPX/1/1">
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
