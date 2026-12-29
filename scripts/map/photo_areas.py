"""Writes the areas of Italy and of VersaTiles into assets/photo-areas.json. The satellite map only asks for photos near them.

    pip install shapely
    npm pack world-atlas@2 && tar xzf world-atlas-*.tgz
    curl -o regions.json 'https://geoportale.agea.gov.it/server/rest/services/AgEA/Limiti_Amministrativi/FeatureServer/1/query?where=1%3D1&outFields=den_reg&outSR=4326&maxAllowableOffset=0.003&geometryPrecision=3&f=geojson'
    python3 scripts/map/photo_areas.py package/countries-10m.json regions.json

AGEA flies over a third of Italy each year. Which regions belong to which year is in its services Quadro_Unione_<year>. When it has
photos of a new year, change YEARS here and the sources in src/services/mapStyles.ts. The other borders in the file stay as they are.
"""
import json
import sys
from pathlib import Path

from shapely.geometry import Polygon, shape
from shapely.ops import unary_union

YEARS = {
    'italy2022': ['Liguria', 'Puglia', 'Marche', 'Abruzzo', 'Toscana', 'Sardegna', 'Sicilia'],
    'italy2023': ['Umbria', 'Lazio', 'Friuli-Venezia Giulia', 'Campania', 'Basilicata', 'Emilia-Romagna', 'Trentino-Alto Adige'],
    'italy2024': ['Calabria', 'Lombardia', 'Molise', 'Piemonte', "Valle d'Aosta", 'Veneto'],
}
# Where tiles.versatiles.org has photos from planes, from https://versatiles.org/sources/ and tried out on 29 December 2026.
# Finland, Estonia and Malta are in that list too, but had no tiles yet.
SHARP = [
    'Germany', 'Austria', 'Switzerland', 'Liechtenstein', 'France', 'Luxembourg', 'Belgium', 'Netherlands', 'Denmark', 'Czechia', 'Slovakia',
    'Hungary', 'Romania', 'Croatia', 'Portugal', 'Latvia', 'Lithuania', 'Albania', 'Montenegro', 'Cyprus',
]
# West, south, east, north. Islands far away have none.
EUROPE = (-10, 34, 35, 71)
KM = 1 / 111.2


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
        outlines = [ring(p[0]) for p in parts]
        out[c['properties']['name']] = unary_union([Polygon(o).buffer(0) for o in outlines if len(o) > 3])
    return out


def rings(shapes, wider, detail):
    """One outline around all of them, a little wider, so that no gap is left between two areas. Both in km."""
    area = unary_union(shapes).buffer(wider * KM * 1.3).simplify(detail * KM)
    return [[[round(c, 2) for c in p] for p in part.exterior.coords] for part in getattr(area, 'geoms', [area])]


world, regions = (json.loads(Path(p).read_text()) for p in sys.argv[1:3])
world = countries(world)
regions = {f['properties']['den_reg']: shape(f['geometry']).buffer(0) for f in regions['features']}
target = Path(__file__).parents[2] / 'assets' / 'photo-areas.json'
areas = json.loads(target.read_text())
for year, names in YEARS.items():
    areas[year] = rings([regions[n] for n in names], 2, 1.5)
box = Polygon([(EUROPE[0], EUROPE[1]), (EUROPE[2], EUROPE[1]), (EUROPE[2], EUROPE[3]), (EUROPE[0], EUROPE[3])])
areas['others'] = rings([world[n].intersection(box) for n in SHARP], 5, 5)
target.write_text(json.dumps(areas, separators=(',', ':')) + '\n')
print({k: (len(v), sum(map(len, v))) for k, v in areas.items()}, target.stat().st_size, 'bytes')
