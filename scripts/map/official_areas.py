"""Writes where each official map is used into assets/official-areas.json, see src/lib/officialMaps.ts.

    pip install shapely
    npm pack world-atlas@2 && tar xzf world-atlas-*.tgz
    curl -o states.json 'https://sgx.geodatenzentrum.de/wfs_vg250?service=WFS&version=2.0.0&request=GetFeature&typeNames=vg250:vg250_lan&outputFormat=application/json&srsName=EPSG:4326'
    curl -o provinces.json https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
    python3 -I scripts/map/official_areas.py package/countries-10m.json states.json provinces.json

Add a line to AREAS for a new map. The first area in officialMaps.ts that holds a place counts, so parts of a country come before the whole.
"""
import json
import sys
from pathlib import Path

from shapely.geometry import Polygon, box, shape
from shapely.ops import unary_union

KM = 1 / 111.2
EUROPE = box(-25, 34, 45, 72)

# Name of the area: countries of world-atlas or states of Germany and Australia, where to cut them, and the detail in km if not 1.
AREAS = {
    'swiss': (['Switzerland', 'Liechtenstein'], None),
    'austria': (['Austria'], None),
    'bavaria': (['Bayern', 'Bayern (Bodensee)'], None),
    'badenWuerttemberg': (['Baden-Württemberg', 'Baden-Württemberg (Bodensee)'], None),
    'germany': (['Germany'], None),
    'france': (['France', 'Monaco'], EUROPE),
    'franceOverseas': (['France'], 'outside of Europe'),
    'spain': (['Spain'], None),
    'belgium': (['Belgium'], None),
    'netherlands': (['Netherlands'], EUROPE),
    'czechia': (['Czechia'], None),
    'croatia': (['Croatia'], None),
    # Its map has nothing on Svalbard and Jan Mayen.
    'norway': (['Norway'], box(3, 57, 32, 71.5), 2),
    'estonia': (['Estonia'], None),
    'usa': (['United States of America', 'Puerto Rico', 'U.S. Virgin Is.'], None, 4),
    'canada': (['Canada'], None, 6),
    'japan': (['Japan'], None, 2),
    'taiwan': (['Taiwan'], None),
    'queensland': (['Queensland'], None, 2),
    'newSouthWales': (['New South Wales', 'Australian Capital Territory', 'Jervis Bay Territory'], None, 2),
    'tasmania': (['Tasmania'], box(143, -44.5, 149.5, -39), 2),
}


def countries(atlas):
    """The borders in a TopoJSON file."""
    (sx, sy), (tx, ty) = atlas['transform']['scale'], atlas['transform']['translate']
    lines = []
    for arc in atlas['arcs']:
        x = y = 0
        line = []
        for dx, dy in arc:
            x, y = x + dx, y + dy
            line.append((x * sx + tx, y * sy + ty))
        lines.append(line)

    def ring(arcs):
        points = []
        for i in arcs:
            line = lines[i] if i >= 0 else lines[~i][::-1]
            points += line[1:] if points else line
        return points

    out = {}
    for c in atlas['objects']['countries']['geometries']:
        parts = c.get('arcs', []) if c['type'] == 'MultiPolygon' else [c['arcs']] if c['type'] == 'Polygon' else []
        out[c['properties']['name']] = unary_union([Polygon(o).buffer(0) for o in (ring(p[0]) for p in parts) if len(o) > 3])
    return out


def rings(area, detail):
    """Outlines a little wider than the border, so that no gap is left between two countries."""
    area = area.buffer(1.5 * detail * KM).simplify(detail * KM)
    parts = sorted(getattr(area, 'geoms', [area]), key=lambda p: -p.area)
    return [[[round(c, 2) for c in p] for p in part.exterior.coords] for part in parts]


world, states, provinces = (json.loads(Path(p).read_text()) for p in sys.argv[1:4])
known = countries(world)
australian = [f for f in provinces['features'] if f['properties'].get('admin', 'Australia') == 'Australia']
for f in states['features'] + australian:
    name = f['properties'].get('gen') or f['properties']['name']
    known[name] = unary_union([known[name], shape(f['geometry']).buffer(0)]) if name in known else shape(f['geometry']).buffer(0)
areas = {}
for key, (names, cut, *detail) in AREAS.items():
    area = unary_union([known[n] for n in names])
    if cut is not None:
        area = area.difference(EUROPE) if cut == 'outside of Europe' else area.intersection(cut)
    areas[key] = rings(area, *(detail or [1]))
target = Path(__file__).resolve().parents[2] / 'assets' / 'official-areas.json'
target.write_text(json.dumps(areas, separators=(',', ':')) + '\n')
print({k: (len(v), sum(map(len, v))) for k, v in areas.items()}, target.stat().st_size, 'bytes')
