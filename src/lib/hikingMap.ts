import type { ExpressionSpecification, FilterSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import { isLocal, needsWorldLines, servicesIn, WORLD_LINES } from './mapAreas';
import type { Box } from './tiles';

// Our own map, in the manner of the Swiss national map. It is drawn on the device from open data of many services, which each
// only cover their country. Several layers for the same thing are therefore normal: at any place only one of them has data.

/** Measured in the original map. */
const COLORS = {
  ground: '#fdfdfe', forest: '#c8e0b8', forestEdge: '#7fb35c', park: '#dcedd2', town: '#e9e6e3', building: '#0c0c0c',
  shadow: '#465f7d', sun: '#ffe27a', contour: '#d09a55', rockContour: '#23262a', rock: '#8d939a', swissRock: '#acb1b8', iceContour: '#4a9ccb',
  ice: '#eef7fd', water: '#a4d8fc', waterEdge: '#0a84c4',
  motorway: '#fcc03c', main: '#f4ac94', connect: '#fcf484', road: '#ffffff', edge: '#141414', rail: '#cc1c1c',
  text: '#141414', waterText: '#1f7db8', halo: '#ffffff',
};
export type MapColors = typeof COLORS;

/** The same colors with less light. */
export const dimmed = (hex: string, by: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('');

type Value = number | ExpressionSpecification;
type Filter = ExpressionSpecification;

const x = (v: unknown) => v as ExpressionSpecification;
/** A size at zoom 12, 13 and so on. */
const at = (...v: number[]) => x(['interpolate', ['linear'], ['zoom'], ...v.flatMap((n, i) => [12 + i, n])]);
const is = (name: string, ...v: (string | number)[]): Filter => x(v.length === 1 ? ['==', ['get', name], v[0]] : ['in', ['get', name], ['literal', v]]);
const kind = (...v: string[]) => is('class', ...v);
const sub = (...v: string[]) => is('subclass', ...v);
const klasse = (...v: string[]) => is('klasse', ...v);
const all = (...v: Filter[]) => x(['all', ...v]);
const not = (v: Filter) => x(['!', v]);
const has = (name: string) => x(['has', name]);
const get = (name: string) => x(['get', name]);
const bridge = is('brunnel', 'bridge');
const tunnel = is('brunnel', 'tunnel');
const paved = is('surface', 'paved');
const height = x(['to-number', get('ele')]);
const every = (step: number) => x(['==', ['%', height, step], 0]);

/** Width of the colored part at zoom 12 to 16, a quarter thinner than in the original. The black edges come on top. */
const ROADS: [id: string, color: 'road' | 'motorway' | 'connect' | 'main', filter: Filter, widths: number[]][] = [
  ['track', 'road', all(kind('track'), paved), [0, 1.4, 2.3, 2.9, 5]],
  ['service', 'road', all(kind('service'), not(has('service'))), [0, 1.2, 2.1, 2.9, 5.3]],
  ['minor', 'road', kind('minor'), [1.4, 2.2, 3.6, 4.1, 7.2]],
  ['tertiary', 'road', kind('tertiary'), [2.1, 2.9, 4.1, 4.8, 7.6]],
  ['ramp', 'motorway', all(kind('motorway', 'trunk'), is('ramp', 1)), [1.8, 2.3, 3, 3.6, 6]],
  ['secondary', 'connect', kind('secondary'), [3.2, 3.6, 4.5, 5, 8.3]],
  ['primary', 'main', kind('primary'), [3.6, 3.9, 5.3, 5.6, 9]],
  ['motorway', 'motorway', all(kind('motorway', 'trunk'), not(is('ramp', 1))), [2.9, 2.9, 3.6, 4.4, 7.6]],
];
/** Black edge on each side of a road. */
const EDGE = [0.9, 1.05, 1.3, 1.45, 1.7];
const withEdge = (widths: number[], more = 0) => widths.map((w, i) => (w ? w + 2 * EDGE[i] + more : 0));
/** Seen from far away, all roads get thinner. */
const wide = (widths: number[]) =>
  x(['interpolate', ['linear'], ['zoom'], 7, widths[0] * 0.25, 10, widths[0] * 0.55, ...widths.flatMap((w, i) => [12 + i, w])]);
/** Moves the two directions of a motorway apart, so that one black line stays between them. Further out they become one road. */
const APART = x(['interpolate', ['linear'], ['zoom'], 9.5, 0, 11, 0.9, 12, 1.3, 13, 0.7, 14, 0]);

/** Widths below are close to the original map. All lines are thinner here, roads and gravel roads the most. */
const THINNER = { roads: 0.8, lines: 0.85, asGiven: 1 };
/** A width times a factor. The zoom may only be used on the outside, so the factor has to go to each step. */
const times = (width: Value, by: number): Value => {
  if (typeof width === 'number') return width * by;
  const [kind, ...rest] = width as unknown as [string, ...Value[]];
  return x(kind === 'interpolate' ? [kind, ...rest.map((v, i) => (i > 1 && i % 2 ? times(v, by) : v))] : ['*', by, width]);
};

/** Where the services have data. Outside of it nothing is requested. */
const SWISS: Box = [5.9, 45.7, 10.6, 47.9];
const GERMANY: Box = [5.8, 47.2, 15.1, 55.1];
const AUSTRIA: Box = [9.4, 46.3, 17.2, 49.1];
const FRANCE: Box = [-5.3, 41.2, 9.7, 51.2];
/** The squares of scripts/map/tiles.py: the Alps and all of Italy. */
const OURS: Box = [5.6, 35.3, 18.7, 48];

const BKG = 'https://sgx.geodatenzentrum.de/gdz_basemapde_vektor/tiles/v2';
const vector = (tiles: string, minzoom: number, maxzoom: number, bounds: Box | null, attribution: string): SourceSpecification => ({
  type: 'vector', tiles: [tiles], minzoom, maxzoom, ...(bounds && { bounds }), attribution,
});
/** `tiles`: where our own tiles are. */
const sources = (tiles: string): Record<string, SourceSpecification> => ({
  // Always the newest data under the same address. The address with a date in it changes every week, and a saved map would be lost.
  base: {
    type: 'vector', tiles: ['https://tiles.openfreemap.org/planet/latest/{z}/{x}/{y}.pbf'], maxzoom: 14,
    attribution: '© OpenStreetMap, OpenMapTiles, OpenFreeMap',
  },
  heights: {
    type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium',
    // Larger than usual: a quarter of the images, and the shading only has to be soft.
    tileSize: 512, minzoom: 6, maxzoom: 12,
  },
  swiss: vector('https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.base.vt/v1.0.0/{z}/{x}/{y}.pbf', 12, 14, SWISS, '© swisstopo'),
  swissRock: vector('https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.relief.vt/v1.0.0/{z}/{x}/{y}.pbf', 13, 14, [5.7, 45.6, 10.8, 47.9], '© swisstopo'),
  german: vector(`${BKG}/bm_web_de_3857/{z}/{x}/{y}.pbf`, 13, 14, GERMANY, '© basemap.de / BKG'),
  germanHeights: vector(`${BKG}/bm_web_hl_de_3857/{z}/{x}/{y}.pbf`, 12, 14, GERMANY, '© basemap.de / BKG'),
  austrianHeights: vector('https://mapsneu.wien.gv.at/basemapv/bmapvhl/3857/tile/{z}/{y}/{x}.pbf', 12, 14, AUSTRIA, '© basemap.at'),
  frenchHeights: vector('https://data.geopf.fr/tms/1.0.0/ISOHYPSE/{z}/{x}/{y}.pbf', 14, 14, FRANCE, '© IGN'),
  // Made of the heights of Mapterhorn. A free service of one person, as for the satellite map.
  [WORLD_LINES]: vector(
    'https://tiles.versatiles.org/tiles/contour-vector/{z}/{x}/{y}', 12, 13, null, '<a href="https://versatiles.org/sources/">VersaTiles sources</a>',
  ),
  ...(tiles && { alps: vector(`${tiles}/{z}/{x}/{y}.pbf`, 12, 13, OURS, 'TINITALY / INGV') }),
});
/**
 * An invisible layer in every style of ours, right below all names. What is drawn on the map goes below it, so that names stay readable.
 * Every style needs it: a layer that should go below one that does not exist is never shown on the phone.
 */
export const NAMES = 'names';
export const namesFromHere: LayerSpecification = { id: NAMES, type: 'background', layout: { visibility: 'none' } };
/**
 * Names appear at once instead of fading in. A fade draws the whole map up to nine more times, and while the map follows a walk that
 * happened after almost every step. The phone still only looks for new places for names every 0.3 seconds. The browser has its own option.
 */
export const NO_FADING = { transition: { duration: 0, delay: 0 } };

/** From this zoom on the same tiles are only drawn larger. */
export const HIKING_MAP_ZOOM = 14;

interface Extra {
  source?: string;
  from?: number;
  to?: number;
}
/** `light`: how bright the symbols are, from 0 to 1. The colors are already dimmed. */
function layers(c: MapColors, light: number): LayerSpecification[] {
  const line = (id: string, layer: string, filter: Filter | null, color: string | ExpressionSpecification, width: Value, o: Extra & {
    dash?: number[]; offset?: Value; gap?: Value; opacity?: Value; butt?: boolean; size?: keyof typeof THINNER;
  } = {}): LayerSpecification => ({
    id, type: 'line', source: o.source ?? 'base', 'source-layer': layer, ...(filter && { filter: filter as FilterSpecification }), minzoom: o.from ?? 0, maxzoom: o.to ?? 24,
    layout: { 'line-join': 'round', 'line-cap': o.butt || o.dash ? 'butt' : 'round' },
    paint: {
      'line-color': color, 'line-width': times(width, THINNER[o.size ?? 'lines']), ...(o.opacity !== undefined && { 'line-opacity': o.opacity }), ...(o.dash && { 'line-dasharray': o.dash }),
      ...(o.offset && { 'line-offset': times(o.offset, THINNER.roads) }), ...(o.gap && { 'line-gap-width': times(o.gap, THINNER.roads) }),
    },
  });
  const fill = (id: string, layer: string, filter: Filter | null, color: string, o: Extra & { opacity?: Value } = {}): LayerSpecification => ({
    id, type: 'fill', source: o.source ?? 'base', 'source-layer': layer, ...(filter && { filter: filter as FilterSpecification }), minzoom: o.from ?? 0, maxzoom: o.to ?? 24,
    paint: { 'fill-color': color, ...(o.opacity !== undefined && { 'fill-opacity': o.opacity }) },
  });
  const pattern = (id: string, layer: string, filter: Filter | null, image: string, o: Extra = {}): LayerSpecification => ({
    id, type: 'fill', source: o.source ?? 'base', 'source-layer': layer, ...(filter && { filter: filter as FilterSpecification }), minzoom: o.from ?? 0, maxzoom: o.to ?? 24,
    paint: { 'fill-pattern': image, 'fill-opacity': light },
  });
  const label = (id: string, layer: string, filter: Filter, field: ExpressionSpecification, size: Value, o: Extra & {
    font?: 'Bold' | 'Italic'; color?: string | ExpressionSpecification; halo?: number; layout?: object;
  } = {}): LayerSpecification => ({
    id, type: 'symbol', source: o.source ?? 'base', 'source-layer': layer, filter: filter as FilterSpecification, minzoom: o.from ?? 0, maxzoom: o.to ?? 24,
    layout: {
      'text-field': field, 'text-font': [`Map ${o.font ?? 'Regular'}`], 'text-size': size, 'text-max-width': 7, 'text-line-height': 1.05, 'text-padding': 3,
      ...o.layout,
    },
    paint: { 'text-color': o.color ?? c.text, 'text-halo-color': c.halo, 'text-halo-width': o.halo ?? 1.8, 'icon-opacity': light },
  });
  const icon = (id: string, layer: string, filter: Filter, image: string, o: Extra): LayerSpecification => ({
    id, type: 'symbol', source: o.source ?? 'base', 'source-layer': layer, filter: filter as FilterSpecification, minzoom: o.from ?? 0, maxzoom: o.to ?? 24,
    layout: { 'icon-image': image, 'icon-allow-overlap': true, 'icon-padding': 0 }, paint: { 'icon-opacity': light },
  });

  /** In the language of the place, and in Latin letters, because the map brings no others. */
  const name = x(['coalesce', get('name:latin'), get('name'), '']);
  /** Some roads carry several numbers, as in "1;14". One is enough for a sign. */
  const firstRef = x(['case', ['in', ';', get('ref')], ['slice', get('ref'), 0, ['index-of', ';', get('ref')]], get('ref')]);

  // Contour lines, every 20 m, thicker every 100 m, and black on rock. Every 50 m where no country has finer ones.
  const thin = at(0.5, 0.6, 0.7, 0.8, 1);
  const thinner = at(0.4, 0.5, 0.6, 0.7, 0.9);
  const thick = at(0.8, 1.1, 1.4, 1.7, 2);
  const swissLine = x(['match', get('class'), 'ice', c.iceContour, 'scree', c.rockContour, c.contour]);
  const swissStrong = x(['match', get('class'), 'scree', 0.6, 1]);
  const alpsLine = x(['case', has('rock'), c.rockContour, c.contour]);
  const alpsStrong = x(['case', has('rock'), 0.6, 1]);
  const contours = [
    line('contour-swiss-10', 'contour_line', not(every(20)), swissLine, thinner, { source: 'swiss', from: 15, opacity: swissStrong }),
    line('contour-swiss-20', 'contour_line', all(every(20), not(every(100))), swissLine, thin, { source: 'swiss', from: 12.6, opacity: swissStrong }),
    line('contour-swiss-100', 'contour_line', every(100), swissLine, thick, { source: 'swiss', from: 12, opacity: swissStrong }),
    line('contour-german-10', 'Hoehenlinie', klasse('10er'), c.contour, thinner, { source: 'germanHeights', from: 13.6 }),
    line('contour-german-20', 'Hoehenlinie', klasse('20er', '50er'), c.contour, thin, { source: 'germanHeights', from: 12.6 }),
    line('contour-german-100', 'Hoehenlinie', klasse('100er', '200er', '500er', '1000er'), c.contour, thick, { source: 'germanHeights', from: 12 }),
    line('contour-austrian-far', 'AUSTRIA_HL_50_100_1000_smooth200m_HL', null, c.contour, x(['match', get('_symbol'), 1, 1.1, 0.6]), { source: 'austrianHeights', from: 12, to: 14 }),
    line('contour-austrian', 'AUSTRIA_HL_20_100_1000_HL', null, c.contour, x(['match', get('_symbol'), 1, 1.5, 0.7]), { source: 'austrianHeights', from: 14 }),
    line('contour-french-20', 'courbe', all(x(['==', ['%', get('altitude'), 20], 0]), x(['!=', ['%', get('altitude'), 100], 0])), c.contour, thin, { source: 'frenchHeights', from: 14 }),
    line('contour-french-100', 'courbe', x(['==', ['%', get('altitude'), 100], 0]), c.contour, thick, { source: 'frenchHeights', from: 14 }),
    line('contour-alps-20', 'contour', all(not(every(100)), not(has('far'))), alpsLine, thin, { source: 'alps', from: 13, opacity: alpsStrong }),
    line('contour-alps-100', 'contour', all(every(100), not(has('far'))), alpsLine, thick, { source: 'alps', from: 12, opacity: alpsStrong }),
    line('contour-alps-far', 'contour', has('far'), alpsLine, thick, { source: 'alps', from: 12, to: 14, opacity: alpsStrong }),
    line('contour-world-50', 'contours', not(every(100)), c.contour, thin, { source: WORLD_LINES, from: 13 }),
    line('contour-world-100', 'contours', every(100), c.contour, thick, { source: WORLD_LINES, from: 12 }),
  ];
  const alongContour = { 'symbol-placement': 'line', 'symbol-spacing': 420 };
  const contourName = (id: string, layer: string, filter: Filter, field: ExpressionSpecification, source: string, o: Extra = {}) =>
    label(`contour-name-${id}`, layer, filter, field, 12.5, { source, from: 13.4, font: 'Italic', color: c.contour, layout: alongContour, ...o });
  const contourNames = [
    contourName('swiss', 'contour_line', every(100), x(['to-string', get('ele')]), 'swiss'),
    contourName('german', 'Hoehenlinie', klasse('50er', '100er', '200er', '500er', '1000er'), x(['to-string', get('hoehe')]), 'germanHeights'),
    contourName('austrian-far', 'AUSTRIA_HL_50_100_1000_smooth200m_HL/label', has('_name'), x(['to-string', get('_name')]), 'austrianHeights', { to: 14 }),
    contourName('austrian', 'AUSTRIA_HL_20_100_1000_HL/label', has('_name'), x(['to-string', get('_name')]), 'austrianHeights', { from: 14 }),
    contourName('french', 'courbe', x(['==', ['%', get('altitude'), 100], 0]), x(['to-string', get('altitude')]), 'frenchHeights', { from: 14 }),
    contourName('alps', 'contour', all(every(100), not(has('far'))), x(['to-string', get('ele')]), 'alps'),
    contourName('world', 'contours', every(100), x(['to-string', get('ele')]), WORLD_LINES),
  ];

  // Grey, thin strokes: they show the shape of a cliff, but paths and names on them have to stay readable.
  const stroke = x(['interpolate', ['linear'], ['zoom'], ...[[13, 0.8], [14, 0.9], [16, 1.8]].flatMap(([z, w]) => [z, ['*', ['+', 0.35, ['*', 0.25, get('w')]], w]])]);
  const rocks = [
    pattern('rock-scree', 'landcover', sub('scree'), 'scree', { from: 12.6 }),
    // Lighter, because these strokes are wider than ours.
    fill('rock-swiss', 'hachure', null, c.swissRock, { source: 'swissRock', from: 13 }),
    line('rock-alps-far', 'rock', has('far'), c.rock, stroke, { source: 'alps', from: 13, to: 14, butt: true, size: 'asGiven' }),
    line('rock-alps', 'rock', not(has('far')), c.rock, stroke, { source: 'alps', from: 14, butt: true, size: 'asGiven' }),
  ];

  // Below zoom 6 the data only has loose pieces of motorways.
  const wayStart = (id: string) => (id === 'track' ? 14 : id === 'service' ? 13 : id === 'minor' ? 11.5 : id === 'tertiary' ? 10 : id === 'secondary' ? 8.5 : 6);
  const offset = (id: string) => (id === 'motorway' ? { offset: APART } : {});
  // Seen from further out, tunnels look like the rest, so that no road has gaps.
  const throughTunnels = x(['any', ['<', ['zoom'], 12], not(tunnel)]);
  // Expressways are only pieces between main roads, which the data has from zoom 7 on.
  const connected = x(['any', ['>=', ['zoom'], 7], not(kind('trunk'))]);
  // Bridges are drawn here too, because the layers for them on top only have their edges from close by.
  const onGround = (filter: Filter) => all(filter, throughTunnels, connected);
  const footways = sub('footway', 'cycleway', 'pedestrian', 'steps', 'bridleway');
  const path = wide([0.9, 1.1, 1.45, 1.7, 2.1]);
  const field = wide([0.9, 1.2, 1.7, 2, 2.4]);
  const cableCar = sub('gondola', 'cable_car', 'mixed_lift');
  const lake = not(is('intermittent', 1));
  const beside = { 'text-variable-anchor': ['left', 'right', 'bottom', 'top'], 'text-radial-offset': 0.7 };

  return [
    { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
    // Houses are only in the data from close by.
    fill('town', 'landuse', kind('residential', 'suburb', 'quarter', 'neighbourhood'), c.town, { to: 13 }),
    fill('ice', 'landcover', kind('ice'), c.ice),
    fill('park', 'landcover', sub('park', 'garden', 'allotments', 'golf_course', 'village_green', 'recreation_ground'), c.park, { from: 11 }),
    fill('park-sport', 'landuse', kind('pitch', 'track', 'playground', 'stadium', 'cemetery', 'zoo'), c.park, { from: 12 }),
    fill('forest', 'landcover', kind('wood'), c.forest),
    fill('forest-scrub', 'landcover', sub('scrub'), c.forest, { opacity: 0.6 }),
    fill('forest-trees', 'Vegetationsflaeche', klasse('Gehölz', 'Gebüsch', 'Bewuchs, Gehölz'), c.forest, { source: 'german', from: 13 }),
    line('forest-edge', 'landcover', kind('wood'), c.forestEdge, at(0, 0.3, 0.6, 0.8, 1.2), { from: 13 }),
    pattern('forest-orchard', 'landcover', sub('orchard'), 'orchard', { from: 13 }),
    {
      id: 'shadow', type: 'hillshade', source: 'heights',
      paint: {
        // See-through, so that the ground keeps its color and steep faces never get darker than in the original.
        'hillshade-exaggeration': x(['interpolate', ['linear'], ['zoom'], 6, 0.35, 11, 0.6, 13, 0.7]), 'hillshade-shadow-color': `${c.shadow}66`,
        'hillshade-highlight-color': `${c.sun}38`, 'hillshade-accent-color': `${c.shadow}22`, 'hillshade-illumination-direction': 315,
      },
    },
    ...rocks,
    ...contours,
    pattern('text-graves', 'landuse', kind('cemetery'), 'graves', { from: 13.5 }),
    line('water-stream', 'waterway', all(kind('stream', 'ditch', 'drain', 'canal'), not(tunnel)), c.waterEdge, at(0.7, 0.9, 1.2, 1.5, 2.2), { from: 11 }),
    line('water-river-edge', 'waterway', all(kind('river'), not(tunnel)), c.waterEdge, wide([2.2, 2.8, 3.6, 4.4, 6])),
    line('water-river', 'waterway', all(kind('river'), not(tunnel)), c.water, at(0.6, 1, 1.6, 2.2, 3.4), { from: 13 }),
    fill('water', 'water', lake, c.water),
    line('water-edge', 'water', lake, c.waterEdge, wide([0.7, 0.9, 1.1, 1.3, 1.6])),
    line('border', 'boundary', all(x(['<=', get('admin_level'), 2]), not(is('maritime', 1))), c.edge, wide([1.6, 1.8, 2, 2.2, 2.6]), { dash: [6, 2, 1, 2], opacity: 0.55 }),

    // Paths: a thin line for field tracks, dashes for footpaths. The worldwide data only has most of them from zoom 14 on.
    line('way-foot', 'transportation', all(kind('path'), footways, not(tunnel)), c.edge, wide([0.7, 0.8, 0.95, 1.1, 1.5]), { from: 14.2, dash: [4, 1.6] }),
    line('way-path', 'transportation', all(kind('path'), not(footways), not(sub('platform')), not(tunnel)), c.edge, path, { from: 14, dash: [6, 1.8] }),
    line('way-field', 'transportation', all(kind('track'), not(paved), not(tunnel)), c.edge, field, { from: 14, size: 'roads' }),
    line('way-path-swiss', 'transportation', all(kind('path'), not(tunnel)), c.edge, path, { source: 'swiss', from: 12.6, to: 14, dash: [6, 1.8] }),
    line('way-field-swiss', 'transportation', all(kind('track'), not(tunnel)), c.edge, field, { source: 'swiss', from: 12.6, to: 14, size: 'roads' }),
    line('way-path-alps', 'way', kind('path'), c.edge, path, { source: 'alps', from: 13, to: 14, dash: [6, 1.8] }),
    line('way-field-alps', 'way', kind('track'), c.edge, field, { source: 'alps', from: 13, to: 14, size: 'roads' }),
    line('way-field-german', 'Verkehrslinie', klasse('Wirtschaftsweg'), c.edge, x(['match', get('oberflaeche'), 'Leicht befestigt', 1.2, 0.8]), { source: 'german', from: 13, to: 14, size: 'roads' }),
    line('way-lane-german-edge', 'Verkehrslinie', klasse('Hauptwirtschaftsweg'), c.edge, at(0, 3.2, 4.9), { source: 'german', from: 13, to: 14, size: 'roads' }),
    line('way-lane-german', 'Verkehrslinie', klasse('Hauptwirtschaftsweg'), c.road, at(0, 1.1, 2.3), { source: 'german', from: 13, to: 14, size: 'roads' }),

    // The outline makes small houses larger than they are, as in the original.
    ...([['german', 'Gebaeudeflaeche'], ['swiss', 'building']] as const).flatMap(([source, layer]) => [
      fill(`building-${source}`, layer, null, c.building, { source, from: 13, to: 14 }),
      line(`building-${source}-edge`, layer, null, c.building, 1, { source, from: 13, to: 14, size: 'asGiven' }),
    ]),
    fill('building', 'building', null, c.building, { from: 13 }),
    line('building-edge', 'building', null, c.building, at(0.8, 1, 1.1, 0.8, 0.4), { from: 13, size: 'asGiven' }),

    // Below ground: only the edges, dashed.
    line('edge-tunnel', 'transportation', all(tunnel, kind('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor')), c.edge, 1.1, { from: 12, dash: [4, 2.5], gap: at(3, 4, 5.5, 7, 11), size: 'roads' }),
    line('rail-tunnel', 'transportation', all(tunnel, kind('rail'), not(has('service'))), c.rail, x(['interpolate', ['linear'], ['zoom'], 8, 0.7, 11, 1.3]), { dash: [4, 2.5] }),
    // All black edges first, then all colors, so that crossings stay open.
    ...ROADS.map(([id, , filter, w]) => line(`edge-${id}`, 'transportation', onGround(filter), c.edge, wide(withEdge(w)), { from: wayStart(id), ...offset(id), size: 'roads' })),
    ...ROADS.map(([id, color, filter, w]) => line(`road-${id}`, 'transportation', onGround(filter), c[color], wide(w), { from: wayStart(id), ...offset(id), size: 'roads' })),
    line('rail-siding', 'transportation', all(kind('rail'), has('service'), not(tunnel)), c.rail, at(0, 0.8, 1, 1.3, 1.8), { from: 13 }),
    line('rail', 'transportation', all(kind('rail'), not(has('service')), not(tunnel)), c.rail, wide([2.8, 2.8, 2.6, 2.8, 3.2])),
    line('lift', 'transportation', all(kind('aerialway'), not(cableCar)), c.edge, at(0.7, 0.8, 1, 1.2, 1.6), { from: 13 }),
    line('lift-cable-car', 'transportation', all(kind('aerialway'), cableCar), c.rail, at(1, 1.2, 1.4, 1.6, 2), { from: 11 }),
    // Bridges lie on top of everything they cross.
    ...ROADS.map(([id, , filter, w]) => line(`edge-over-${id}`, 'transportation', all(filter, bridge), c.edge, wide(withEdge(w, 0.5)), { butt: true, from: Math.max(13, wayStart(id)), ...offset(id), size: 'roads' })),
    ...ROADS.map(([id, color, filter, w]) => line(`road-over-${id}`, 'transportation', all(filter, bridge), c[color], wide(w), { butt: true, from: wayStart(id), ...offset(id), size: 'roads' })),

    line('forest-row', 'Vegetationslinie', null, c.forestEdge, at(0, 2, 3, 3.6, 5), { source: 'german', from: 13.6, dash: [1, 1.4], size: 'asGiven' }),
    {
      id: 'forest-tree', type: 'circle', source: 'german', 'source-layer': 'Vegetationspunkt', minzoom: 13.6,
      paint: { 'circle-color': c.forestEdge, 'circle-radius': at(1, 1.6, 2, 2.4, 3) },
    },
    icon('icon-cross', 'Historischer_Punkt', klasse('Bildstock, Wegekreuz, Gipfelkreuz'), 'cross', { source: 'german', from: 14 }),
    icon('icon-chapel', 'Gebaeudepunkt', klasse('Kapelle'), 'chapel', { source: 'german', from: 13.4 }),
    icon('icon-mast', 'Bauwerkspunkt', klasse('Funkmast', 'Sende-, Funkturm, Fernmeldeturm', 'Windrad'), 'mast', { source: 'german', from: 13.6 }),
    icon('icon-church', 'poi', all(kind('place_of_worship'), sub('christian')), 'church', { from: 14 }),
    icon('icon-hospital', 'poi', sub('hospital'), 'hospital', { from: 13 }),

    namesFromHere,
    ...contourNames,
    label('name-stream', 'waterway', all(has('name'), not(tunnel)), name, 13, { from: 13.4, font: 'Italic', color: c.waterText, layout: { 'symbol-placement': 'line', 'symbol-spacing': 500, 'text-letter-spacing': 0.05 } }),
    label('name-river', 'waterway', all(kind('river'), has('name')), name, at(15, 16, 17, 18, 20), { from: 11, font: 'Italic', color: c.waterText, layout: { 'symbol-placement': 'line', 'symbol-spacing': 600, 'text-letter-spacing': 0.08 } }),
    label('name-water', 'water_name', has('name'), name, at(12, 13, 14.5, 16, 18), { from: 9, font: 'Italic', color: c.waterText }),
    label('name-wood', 'Name_Punkt', klasse('Wald'), get('name'), at(13, 14, 17, 19, 22), { source: 'german', from: 12.5, font: 'Italic', layout: { 'text-letter-spacing': 0.06 } }),
    label('name-peak', 'mountain_peak', kind('peak', 'volcano'), x(['format', name, {}, '\n', {}, ['to-string', ['coalesce', get('ele'), '']], { 'font-scale': 0.85 }]),
      x(['interpolate', ['linear'], ['zoom'], ...[[11, 13, 11.5], [12, 15, 12.5], [14, 18, 14.5], [16, 21, 17]].flatMap(([z, first, rest]) => [z, ['match', get('rank'), 1, first, rest]])]),
      { from: 11, layout: { 'icon-image': 'peak', 'text-anchor': 'bottom', 'text-offset': [0, -0.4], 'symbol-sort-key': ['-', 0, ['to-number', get('ele'), 0]] } }),
    label('name-pass', 'mountain_peak', kind('saddle'), x(['format', name, {}, ' ', {}, ['to-string', ['coalesce', get('ele'), '']], { 'font-scale': 0.9 }]), at(12, 12.5, 13.5, 15, 17), { from: 13.4, font: 'Italic' }),
    label('name-hut', 'poi', all(kind('lodging'), sub('alpine_hut', 'wilderness_hut')), name, at(12, 13, 14, 15.5, 17), { from: 13, layout: { 'icon-image': 'hut', 'icon-allow-overlap': true, 'text-optional': true, ...beside } }),
    label('name-farm', 'place', kind('hamlet', 'isolated_dwelling'), name, at(12, 14, 15.5, 17, 19), { from: 12.6 }),
    label('name-quarter', 'place', kind('suburb', 'quarter', 'neighbourhood'), name, at(14, 17, 20, 22, 25), { from: 12.8, font: 'Italic' }),
    label('name-station', 'poi', all(kind('railway'), sub('station', 'halt')), name, 14, { from: 13.6, color: c.rail, layout: { 'icon-image': 'station', 'icon-allow-overlap': true, 'text-optional': true, ...beside } }),
    label('name-road', 'transportation_name', all(kind('motorway', 'trunk', 'primary', 'secondary'), has('ref'), not(sub('junction'))), firstRef, 12, {
      from: 11, halo: 0,
      layout: {
        'symbol-placement': 'line', 'symbol-spacing': 460, 'icon-image': 'box', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 4, 1, 4],
        'text-rotation-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'text-padding': 12,
      },
    }),
    label('name-village', 'place', kind('village'), name, at(16, 18.5, 21.5, 24, 28), { from: 11 }),
    label('name-town', 'place', kind('town', 'city'), name, x(['interpolate', ['linear'], ['zoom'], 6, 13, 9, 16, 12, 23, 13, 28, 14, 32, 15, 34]), {
      to: 15.4, font: 'Bold', halo: 2.4, layout: { 'text-transform': ['step', ['zoom'], 'none', 12.6, 'uppercase'], 'text-max-width': 12, 'symbol-sort-key': ['coalesce', get('rank'), 99] },
    }),
    label('name-country', 'place', kind('country'), name, 16, { to: 7, layout: { 'text-letter-spacing': 0.15 } }),
  ];
}

/** `light`: 1 for a bright map, less for the dark. `files`: the address of the folder public/map. `tiles`: the address of our own tiles, if there are any. */
export function hikingMap(files: string, tiles: string, light: number): StyleSpecification {
  const colors = Object.fromEntries(Object.entries(COLORS).map(([k, v]) => [k, dimmed(v, light)])) as MapColors;
  return {
    version: 8,
    ...NO_FADING,
    glyphs: `${files}/letters/{fontstack}/{range}.pbf`,
    sprite: `${files}/symbols`,
    sources: sources(tiles),
    layers: layers(colors, light).filter((l) => tiles || !('source' in l) || l.source !== 'alps'),
  };
}

/** The map with only these layers, and the sources they need. */
function only(style: StyleSpecification, keep: (source: string, layer: string) => boolean): StyleSpecification {
  const layers = style.layers.filter((l) => !('source' in l) || keep(l.source as string, l.id));
  const used = new Set(layers.map((l) => ('source' in l ? l.source : '')));
  return { ...style, sources: Object.fromEntries(Object.entries(style.sources).filter(([key]) => used.has(key))), layers };
}

/** The map with only these services of single countries. Whatever covers the whole world stays. With the lines of the whole world, there are no others. */
export function withServices(style: StyleSpecification, services: string[]): StyleSpecification {
  const world = services.includes(WORLD_LINES);
  return only(style, (source, layer) => !isLocal(source) || (services.includes(source) && !(world && layer.startsWith('contour-') && source !== WORLD_LINES)));
}

/** A square of the map that touches the area can reach this far beyond it. */
const NEAR = 0.1; // degrees

/**
 * Only the services that have something in one of these areas. Saving a map asks every service for the whole area, unlike showing it, and only
 * a few requests run at a time. So a German server that does not answer would hold up a map of Switzerland.
 */
export function onlyIn(style: StyleSpecification, boxes: Box[]): StyleSpecification {
  const services = boxes.flatMap(([w, s, e, n]) => servicesIn([w - NEAR, s - NEAR, e + NEAR, n + NEAR]));
  // Along a border the map can show both kinds of contour lines, one after the other.
  if (boxes.some(needsWorldLines)) services.push(WORLD_LINES);
  return only(style, (source) => !isLocal(source) || services.includes(source));
}
