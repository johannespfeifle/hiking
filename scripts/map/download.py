#!/usr/bin/env python3
"""Step 1 of the files for our own map: downloads what tiles.py and ways.py need into the current folder, about 6 GB.

Run all steps in an empty folder outside of the project, with 15 GB of free space:

    pip install numpy scipy shapely contourpy rasterio pyproj pyarrow pillow mapbox-vector-tile fonttools brotli
    python3 .../scripts/map/download.py
    python3 .../scripts/map/tiles.py --all          # about 25 minutes with 4 processors
    python3 .../scripts/map/ways.py .../hiking-map

Rocks, trails and borders come from Overture Maps (OpenStreetMap data, ODbL), the heights of Italy from TINITALY 1.1
(Tarquini S. et al., INGV, CC BY 4.0, https://doi.org/10.13127/tinitaly/1.1). tiles.py loads all other heights itself.
"""

import concurrent.futures
import os
import re
import sys
import time
import urllib.request
import zipfile

import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

BUCKET = 'overturemaps-us-west-2/release'
# West, south, east, north: the Alps and all of Italy. AREA=6.5,35.3,18.7,46 in front of the command takes less.
AREA = tuple(map(float, os.environ.get('AREA', '5,35.3,18.7,48.1').split(',')))
TINITALY = 'https://tinitaly.pi.ingv.it/data_1.1/'


def overture():
    options = {'tls_ca_file_path': os.environ['SSL_CERT_FILE']} if os.environ.get('SSL_CERT_FILE') else {}
    pa.set_io_thread_count(48)
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'), **options)
    release = max(f.base_name for f in s3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory)
    print('Overture', release, flush=True)
    west, south, east, north = AREA
    side = lambda k: pc.field('bbox', k)
    here = (side('xmin') < east) & (side('xmax') > west) & (side('ymin') < north) & (side('ymax') > south)

    def groups(theme, wanted):
        data = ds.dataset(f'{BUCKET}/{release}/{theme}/', filesystem=s3, partitioning=None)
        with concurrent.futures.ThreadPoolExecutor(32) as pool:
            return [
                g
                for f in pool.map(lambda f: list(f.split_by_row_group(filter=wanted)), data.get_fragments(filter=wanted))
                for g in f
            ]

    def read(group, columns, wanted, tries=4):
        try:
            return group.to_table(columns=columns, filter=wanted)
        except OSError:
            if tries == 1:
                raise
            time.sleep(3)
            return read(group, columns, wanted, tries - 1)

    def save(name, theme, columns, wanted, change=lambda t: t):
        wanted = here & wanted
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            table = pa.concat_tables(pool.map(lambda g: change(read(g, columns, wanted)), groups(theme, wanted)))
        pq.write_table(table, f'land/{name}.parquet')
        print(name, table.num_rows, flush=True)

    def tunnels(t):
        flags = [any('is_tunnel' in (part['values'] or []) for part in row or []) for row in t['road_flags'].to_pylist()]
        return pa.table({'class': t['class'], 'tunnel': pa.array(flags, pa.bool_()), 'geometry': t['geometry']})

    save('land', 'theme=base/type=land', ['class', 'geometry'], pc.field('class').isin(['bare_rock', 'scree']))
    save(
        'country',
        'theme=divisions/type=division_area',
        ['country', 'geometry'],
        (pc.field('subtype') == 'country') & (pc.field('class') == 'land'),
    )
    save(
        'ways',
        'theme=transportation/type=segment',
        ['class', 'road_flags', 'geometry'],
        (pc.field('subtype') == 'road') & pc.field('class').isin(['track', 'path']),
        tunnels,
    )


def italy():
    page = urllib.request.urlopen(TINITALY).read().decode()
    # The names hold the lower left corner in UTM zone 32: north / 10 km, then east / 10 km without its hundreds. From 1050 km on, they begin with e.
    squares = sorted(set(re.findall(r'([we]\d{5})_s10', page)))

    def load(n):
        if os.path.exists(f'tif/{n}_s10.tif'):
            return
        with urllib.request.urlopen(f'{TINITALY}{n}_s10/{n}_s10.zip') as answer, open(f'tif/{n}.zip', 'wb') as file:
            while part := answer.read(1 << 22):
                file.write(part)
        with zipfile.ZipFile(f'tif/{n}.zip') as z:
            name = next(i for i in z.namelist() if i.endswith('.tif'))
            with z.open(name) as a, open(f'tif/{n}.part', 'wb') as b:
                while part := a.read(1 << 22):
                    b.write(part)
        os.replace(f'tif/{n}.part', f'tif/{n}_s10.tif')
        os.remove(f'tif/{n}.zip')

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(load, squares))
    print('Italy', len(squares), 'squares', flush=True)


os.makedirs('land', exist_ok=True)
os.makedirs('tif', exist_ok=True)
# Both, or one of them: download.py italy
for step in sys.argv[1:] or ['overture', 'italy']:
    {'overture': overture, 'italy': italy}[step]()
