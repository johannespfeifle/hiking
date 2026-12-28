import type { LayerSpecification, LineLayerSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { dimmed, hikingMap } from './hikingMap';

// The hiking map in white and grey on black, for a screen that gives as little light as possible. It is made from the layers of the hiking map,
// so both always show the same ways. Lines differ by tone and width. Mountains only get light, no shadow, and a black mesh above it leaves fine pixels.

/** Tones from 0, where the screen is off, to 255. */
const TONES = { forest: 18, ice: 30, water: 40, building: 84, contourName: 120, softName: 150, name: 238 };

/** The brightest slope before the mesh, which takes more than half of the light away. */
const SUN = 158;

/** Tone, and width at zoom 14. The first name that fits counts. */
const LINES: [id: RegExp, tone: number, width: number][] = [
  [/^contour-.*-(100|far)$/, 104, 0.9],
  [/^contour-/, 66, 0.5],
  [/^water-stream$/, 150, 0.75],
  // The colored part of a river only begins at zoom 13.
  [/^water-river-edge$/, 150, 1.7],
  [/^water-edge$/, 150, 0.9],
  [/^border$/, 120, 1.4],
  [/^way-path/, 255, 1.7],
  [/^way-foot$/, 205, 1],
  [/^(way-(field|lane)-?[a-z]*|road-(over-)?track)$/, 205, 1.1],
  [/^road-(over-)?(minor|service)$/, 122, 1.3],
  [/^road-(over-)?(tertiary|secondary|ramp)$/, 122, 2.2],
  [/^road-/, 122, 3.2],
  [/^edge-tunnel$/, 122, 0.9],
  [/^rail(-tunnel)?$/, 178, 1.1],
  [/^lift/, 178, 0.8],
];
/** Rocks, parks, trees, small symbols and edges would only add light. */
const LEFT_OUT = /^(town|park|rock-|forest-|text-|icon-|building-.*edge|water-river$|way-lane-german-edge|rail-siding)/;
/** Black beside each way, so that contour lines and houses keep away from it. */
const GAP = 1.3;

const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
const grey = (tone: number, light: number) => dimmed('#' + hex(tone).repeat(3), light);
/** The same tone on black, but see-through. */
const veil = (tone: number, light: number) => `#ffffff${hex(tone * light)}`;
const widths = (width: number, more = 0): LineLayerSpecification['paint'] => ({
  'line-width': ['interpolate', ['linear'], ['zoom'], ...[[7, 0.32], [10, 0.56], [12, 0.8], [13, 0.9], [14, 1], [15, 1.15], [16, 1.4]].flatMap(([zoom, by]) => [zoom, width * by + more])] as never,
});

function lines(layer: LineLayerSpecification, light: number): LineLayerSpecification[] {
  const { id } = layer;
  const look = (name: string) => LINES.find(([fits]) => fits.test(name))!;
  // The edges of roads are black already. They only have to fit the thinner road.
  if (/^edge-(?!tunnel)/.test(id)) return [{ ...layer, paint: { 'line-color': '#000000', ...widths(look(id.replace('edge', 'road'))[2], 2 * GAP) } }];
  const [, tone, width] = look(id);
  const dash = /^way-(path|foot)/.test(id) ? [4, 1.8] : layer.paint?.['line-dasharray'];
  const line: LineLayerSpecification = { ...layer, paint: { 'line-color': grey(tone, light), ...widths(width), ...(dash && { 'line-dasharray': dash }) } };
  // Strokes across a railway and dots on a lift tell them from roads, without a color.
  const marks = (cap: 'butt' | 'round', w: number, pattern: number[]): LineLayerSpecification =>
    ({ ...line, id: `${id}-marks`, minzoom: Math.max(11, layer.minzoom ?? 0), layout: { 'line-cap': cap }, paint: { 'line-color': grey(tone, light), ...widths(w), 'line-dasharray': pattern } });
  if (id === 'rail') return [line, marks('butt', 5, [0.2, 1.8])];
  if (id.startsWith('lift')) return [line, marks('round', 3, [0, 5])];
  return [line];
}

/** `light`, `files` and `tiles` as in the hiking map. */
export function blackMap(files: string, tiles: string, light: number): StyleSpecification {
  const style = hikingMap(files, tiles, light);
  const layers = style.layers.filter((l) => !LEFT_OUT.test(l.id)).flatMap((l): LayerSpecification[] => {
    if (l.type === 'background' && l.paint) return [{ ...l, paint: { 'background-color': '#000000' } }];
    if (l.type === 'hillshade') return [{ ...l, paint: {
      ...l.paint, 'hillshade-shadow-color': '#ffffff00', 'hillshade-accent-color': '#ffffff00', 'hillshade-highlight-color': veil(SUN, light),
    } }];
    // Woods and ice are see-through, so that the slopes below them stay visible.
    if (l.type === 'fill') return [{ ...l, paint: { 'fill-color': (/^(forest|ice)/.test(l.id) ? veil : grey)(TONES[l.id.split('-')[0] as 'forest'], light) } }];
    if (l.type === 'line') return lines(l, light);
    if (l.type !== 'symbol') return [l];
    const tone = l.id.startsWith('contour-') ? TONES.contourName : /^name-(stream|river|water|wood|road|quarter|farm)$/.test(l.id) ? TONES.softName : TONES.name;
    const image = l.layout?.['icon-image'];
    return [{
      ...l,
      layout: { ...l.layout, ...(image && { 'icon-image': `${image as string}-black` }) },
      paint: { ...l.paint, 'text-color': grey(tone, light), 'text-halo-color': '#000000', 'text-halo-width': l.id === 'name-road' ? 0 : 2 },
    }];
  });
  // The light and its mesh go right above the ground, because the mesh covers all that is below it.
  const shadow = layers.findIndex((l) => l.id === 'shadow');
  layers.splice(1, 0, ...layers.splice(shadow, 1), { id: 'mesh', type: 'background', paint: { 'background-pattern': 'mesh' } });
  // All of the black first, so that crossings stay open.
  const gaps = layers.filter((l): l is LineLayerSpecification => l.type === 'line' && l.id.startsWith('way-')).map((l): LineLayerSpecification => {
    const width = LINES.find(([fits]) => fits.test(l.id))![2];
    return { ...l, id: `edge-${l.id}`, layout: { 'line-join': 'round' }, paint: { 'line-color': '#000000', ...widths(width, 2 * GAP) } };
  });
  layers.splice(layers.findIndex((l) => l.id.startsWith('way-')), 0, ...gaps);
  const used = new Set(layers.map((l) => 'source' in l && l.source));
  return { ...style, layers, sources: Object.fromEntries(Object.entries(style.sources).filter(([name]) => used.has(name))) };
}
