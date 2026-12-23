import { distance } from './geo';
import type { Ground, Pt, Way, WayType } from './types';

const PAVED = new Set([
  'asphalt', 'paved', 'concrete', 'concrete:lanes', 'concrete:plates', 'paving_stones', 'sett', 'cobblestone',
  'unhewn_cobblestone', 'bricks', 'metal', 'chipseal',
]);
/** Loose stones, but made by people. */
const GRAVEL = new Set(['gravel', 'fine_gravel', 'compacted', 'pebblestone', 'unpaved']);

const typeOf = (highway: string, sac: string | undefined): WayType => {
  if (/^(path|bridleway|via_ferrata)$/.test(highway)) return !sac || sac === 'hiking' ? 'trail' : 'mountain';
  if (/^(footway|steps|pedestrian|cycleway)$/.test(highway)) return 'foot';
  if (highway === 'track') return 'track';
  if (/^(secondary|tertiary)/.test(highway)) return 'road';
  if (/^(primary|trunk|motorway)/.test(highway)) return 'main';
  return 'minor';
};

/** Many ways do not name their surface. Then the type decides: a track is gravel, a road is paved, and a trail is a path. */
function groundOf(type: WayType, tags: Map<string, string>): Ground {
  const surface = tags.get('surface');
  const highway = tags.get('highway');
  if (surface && PAVED.has(surface)) return 'paved';
  if (type === 'trail' || type === 'mountain') {
    // A stony trail is still a trail. Rolled gravel is not.
    return surface === 'compacted' || surface === 'fine_gravel' ? 'gravel' : 'path';
  }
  if (surface) return GRAVEL.has(surface) ? 'gravel' : 'path';
  if (highway === 'steps' || (highway === 'footway' && tags.get('footway') !== 'sidewalk')) return 'path';
  if (type !== 'track') return 'paved';
  const grade = tags.get('tracktype');
  return grade === 'grade1' ? 'paved' : grade === 'grade4' || grade === 'grade5' ? 'path' : 'gravel';
}

/** Reads OpenStreetMap tags like "highway=track surface=gravel". Null if this is no way to walk on, such as a ferry. */
export function readWay(wayTags: string): Way | null {
  const tags = new Map(wayTags.split(' ').map((t) => t.split('=', 2) as [string, string]));
  const highway = tags.get('highway');
  if (!highway) return null;
  const type = typeOf(highway, tags.get('sac_scale'));
  return { type, ground: groundOf(type, tags) };
}

/** Cuts the days of a route where the ground changes. */
export function groundParts(days: Pt[][]): { ground: Ground | 'unknown'; points: Pt[] }[] {
  const parts: ReturnType<typeof groundParts> = [];
  for (const day of days) {
    for (let i = 1; i < day.length; i++) {
      const ground = day[i].way?.ground ?? 'unknown';
      if (i === 1 || parts[parts.length - 1].ground !== ground) parts.push({ ground, points: [day[i - 1]] });
      parts[parts.length - 1].points.push(day[i]);
    }
  }
  return parts;
}

export interface WayLengths {
  /** Metres that are known. */
  known: number;
  unknown: number;
  ground: Record<Ground, number>;
  type: Record<WayType, number>;
}

/** How long a route is on each ground and type of way. Null if nothing is known, as for imported routes. */
export function wayLengths(days: Pt[][]): WayLengths | null {
  const sum: WayLengths = {
    known: 0,
    unknown: 0,
    ground: { path: 0, gravel: 0, paved: 0 },
    type: { trail: 0, mountain: 0, track: 0, foot: 0, minor: 0, road: 0, main: 0 },
  };
  for (const day of days) {
    for (let i = 1; i < day.length; i++) {
      const { way } = day[i];
      const d = distance(day[i - 1], day[i]);
      if (!way) sum.unknown += d;
      else {
        sum.known += d;
        sum.ground[way.ground] += d;
        sum.type[way.type] += d;
      }
    }
  }
  return sum.known > 0 ? sum : null;
}
