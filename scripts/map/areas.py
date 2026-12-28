"""Writes assets/map-areas.json: where Germany is, and where our own tiles are. The app only asks a service near its area.

    curl -O https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
    git -C ../hiking-map ls-tree -r --name-only HEAD > tiles.txt
    python3 scripts/map/areas.py ne_10m_admin_0_countries.geojson tiles.txt

Run it again when scripts/map/tiles.py made tiles for a new area. The other borders are in assets/photo-areas.json.
"""
import json
import math
import re
import sys
from pathlib import Path

DETAIL = 1.5  # km
SMALL = 0.03  # Islands below this size, in square degrees, are close enough to the coast.


def off_line(p, a, b):
    """Distance in km."""
    k = math.cos(math.radians(p[1])) * 111.2
    x1, y1, x2, y2 = (a[0] - p[0]) * k, (a[1] - p[1]) * 111.2, (b[0] - p[0]) * k, (b[1] - p[1]) * 111.2
    dx, dy = x2 - x1, y2 - y1
    length = dx * dx + dy * dy
    t = max(0, min(1, -(x1 * dx + y1 * dy) / length)) if length else 0
    return math.hypot(x1 + t * dx, y1 + t * dy)


def simplify(line):
    keep, legs = {0, len(line) - 1}, [(0, len(line) - 1)]
    while legs:
        a, b = legs.pop()
        far, most = max(((i, off_line(line[i], line[a], line[b])) for i in range(a + 1, b)), key=lambda x: x[1], default=(a, 0))
        if most > DETAIL:
            keep.add(far)
            legs += [(a, far), (far, b)]
    return [[round(c, 2) for c in line[i]] for i in sorted(keep)]


def size(ring):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))) / 2


def border(countries, name):
    shape = next(f['geometry'] for f in countries['features'] if f['properties']['ADMIN'] == name)
    parts = shape['coordinates'] if shape['type'] == 'MultiPolygon' else [shape['coordinates']]
    return [simplify(p[0]) for p in parts if size(p[0]) > SMALL]


def runs(names):
    """Tiles of zoom 12 with something in them or in their quarters, as first and last column of each stretch, by row."""
    rows = {}
    for name in names:
        found = re.search(r'(12|13)/(\d+)/(\d+)\.pbf$', name)
        if found:
            z, x, y = map(int, found.groups())
            rows.setdefault(y >> (z - 12), set()).add(x >> (z - 12))
    out = {}
    for y, columns in sorted(rows.items()):
        row = []
        for x in sorted(columns):
            if row and x - row[-1] <= 2:  # A single empty tile is not worth a stretch of its own.
                row[-1] = x
            else:
                row += [x, x]
        out[y] = row
    return out


countries, tiles = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2]).read_text().splitlines()
target = Path(__file__).parents[2] / 'assets' / 'map-areas.json'
target.write_text(json.dumps({'germany': border(countries, 'Germany'), 'ours': runs(tiles)}, separators=(',', ':')) + '\n')
print(target, target.stat().st_size, 'bytes')
