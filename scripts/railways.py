"""Builds assets/railways.json, the railway lines that the map shows from far away.

The tracks come from Overture Maps (OpenStreetMap data, ODbL). Tracks next to each other become one line, and lines with a
second track count as main lines. Run it again to renew the lines, about once a year:

  pip install numpy pyarrow shapely
  python3 scripts/railways.py <folder for the download, which is kept and used again>
"""
import collections, concurrent.futures, json, math, os, sys, time
import numpy as np, pyarrow as pa, pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq, shapely
from shapely.ops import substring

AREA = (-5.5, 41.2, 19.5, 55.3)  # west, south, east, north
BUCKET = 'overturemaps-us-west-2/release'
KINDS = {'standard_gauge', 'narrow_gauge', 'broad_gauge', 'light_rail', 'funicular', 'unknown'}
GONE = {'is_disused', 'is_abandoned', 'is_under_construction', 'is_razed', 'is_proposed'}
# Metres per degree in the middle of the area. Exact enough to find neighbours.
SCALE = np.array([111320 * math.cos(math.radians(47.5)), 110950])
CELL, STEP = 50, 40  # metres. Tracks up to about 75 m apart become one line.
SPUR, PIECE, FUNICULAR = 1500, 3000, 250  # metres. Shorter branches, loose pieces and funiculars are left out.
TOLERANCE = 25  # metres
start = time.time()


def say(*what):
    print(f'{time.time() - start:5.0f} s', *what, flush=True)


def download(path):
    options = {'tls_ca_file_path': os.environ['SSL_CERT_FILE']} if os.environ.get('SSL_CERT_FILE') else {}
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'), **options)
    release = max(f.base_name for f in s3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory)
    say('Overture', release)
    data = ds.dataset(f'{BUCKET}/{release}/theme=transportation/type=segment/', filesystem=s3, partitioning=None)
    west, south, east, north = AREA
    wanted = (
        (pc.field('subtype') == 'rail') & (pc.field('bbox', 'xmin') < east) & (pc.field('bbox', 'xmax') > west)
        & (pc.field('bbox', 'ymin') < north) & (pc.field('bbox', 'ymax') > south)
    )
    with concurrent.futures.ThreadPoolExecutor(32) as pool:
        groups = [g for f in pool.map(lambda f: list(f.split_by_row_group(filter=wanted)), data.get_fragments(filter=wanted)) for g in f]
    say(len(groups), 'parts to read')

    def read(group, tries=4):
        try:
            return group.to_table(columns=['class', 'rail_flags', 'geometry'], filter=wanted)
        except OSError:
            if tries == 1:
                raise
            time.sleep(3)
            return read(group, tries - 1)

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        pq.write_table(pa.concat_tables(pool.map(read, groups)), path)


def tracks(path):
    """Tracks with passenger trains, as far as the data tells: railways and funiculars."""
    found = [], []
    for batch in pq.ParquetFile(path).iter_batches(20000):
        shapes = shapely.from_wkb(batch['geometry'].to_numpy(zero_copy_only=False))
        for kind, rules, shape in zip(batch['class'].to_pylist(), batch['rail_flags'].to_pylist(), shapes):
            flags = {v for r in rules or [] for v in r['values']}
            passenger = 'is_passenger' in flags
            if kind not in KINDS or (not passenger and (kind == 'unknown' or 'is_freight' in flags)):
                continue
            gone = sorted(tuple(r['between'] or (0, 1)) for r in rules or [] if GONE & set(r['values']))
            at, parts = 0, []
            for a, b in [*gone, (1, 1)]:
                if a - at > 0.01:
                    parts.append(substring(shape, at, a, normalized=True) if gone else shape)
                at = max(at, b)
            found[kind == 'funicular'].extend(shapely.get_coordinates(p) * SCALE for p in parts)
    return [[line for line in lines if len(line) > 1] for lines in found]


def chains(lines):
    """Joins pieces that go straight on, so that a line has as few parts as possible."""
    ends = collections.defaultdict(list)
    for i, line in enumerate(lines):
        for end, way in enumerate((line, line[::-1])):
            step = way[min(4, len(way) - 1)] - way[0]
            ends[tuple(np.round(way[0] * 2))].append((i, end, step / (np.hypot(*step) or 1)))
    after = {}
    for here in ends.values():
        used = set()
        for turn, a, b in sorted((float(p[2] @ q[2]), a, b) for a, p in enumerate(here) for b, q in enumerate(here) if a < b and p[0] != q[0]):
            if turn < -0.7 and not used & {a, b}:
                used |= {a, b}
                after[here[a][:2]], after[here[b][:2]] = here[b][:2], here[a][:2]
    seen = set()

    def follow(i, end):
        while (i, end) in after:
            i, end = after[i, end]
            if i in seen:
                return
            seen.add(i)
            yield lines[i][::-1] if end else lines[i]
            end = 1 - end

    for i, line in enumerate(lines):
        if i not in seen:
            seen.add(i)
            on = list(follow(i, 1))
            yield np.concatenate([*(back[::-1] for back in [*follow(i, 0)][::-1]), line, *on])


def even(line):
    """The same line with a point every few metres, and its length."""
    far = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    new = np.r_[True, np.diff(far) > 0]
    line, far = line[new], far[new]
    at = np.linspace(0, far[-1], max(2, int(far[-1] / STEP) + 1))
    return np.c_[np.interp(at, far, line[:, 0]), np.interp(at, far, line[:, 1])], far[-1]


def runs(flags):
    edges = np.flatnonzero(np.diff(np.r_[False, flags, False].astype(int)))
    return zip(edges[::2].tolist(), edges[1::2].tolist())


def merged(railways, funiculars):
    """One line for all tracks next to each other. Yields the line and where another track runs along."""
    near, result = {}, []
    ways = [(*even(line), False) for line in chains(railways)] + [(*even(line), True) for line in chains(funiculars)]
    say(len(ways), 'tracks')
    for points, _, funicular in sorted(ways, key=lambda w: (w[2], -w[1])):
        cells = np.floor(points / CELL).astype(int).tolist()
        beside = [near.get((x, y)) for x, y in cells]
        for a, b in runs(np.array([n is not None for n in beside])):
            if (b - a) * STEP >= 1000:
                for line, point in beside[a:b]:
                    result[line][1][point] = 1
        for a, b in runs(np.array([n is None for n in beside])):
            ties = (a > 0) + (b < len(points))
            if (b - a) * STEP < (FUNICULAR if funicular else SPUR if ties else PIECE):
                continue
            # Start and end on the lines it leaves.
            before = [result[beside[a - 1][0]][0][beside[a - 1][1]]] if a > 0 else []
            behind = [result[beside[b][0]][0][beside[b][1]]] if b < len(points) else []
            line = np.array([*before, *points[a:b], *behind])
            for j, (x, y) in enumerate(np.floor(line / CELL).astype(int).tolist()):
                for cell in ((x + u, y + v) for u in (-1, 0, 1) for v in (-1, 0, 1)):
                    near.setdefault(cell, (len(result), j))
            result.append((line, np.zeros(len(line))))
    return result


def share(values, metres):
    """How much of the way around each point has it."""
    window = np.ones(min(len(values), max(1, metres // STEP)))
    return np.convolve(values, window, 'same') / np.convolve(np.ones(len(values)), window, 'same')


def split(line, second):
    """Main and other parts. Short changes in between do not count."""
    main = share(share(second, 2000) > 0.3, 12000) > 0.5
    for is_main in (True, False):
        for a, b in runs(main == is_main):
            yield is_main, line[max(0, a - 1):b]


def encode(line):
    """The short text form that decodeLine in src/lib/stops.ts reads, with 4 decimals."""
    text, last = '', (0, 0)
    for point in np.round(line / SCALE * 1e4).astype(int)[:, ::-1].tolist():
        if tuple(point) == last:
            continue
        for now, was in zip(point, last):
            step = (now - was) * 2 if now >= was else (was - now) * 2 - 1
            while step >= 32:
                text += chr((step & 31 | 32) + 63)
                step >>= 5
            text += chr(step + 63)
        last = tuple(point)
    return text


if __name__ == '__main__':
    folder = sys.argv[1]
    source = os.path.join(folder, 'rail.parquet')
    if not os.path.exists(source):
        os.makedirs(folder, exist_ok=True)
        download(source)
    lines = merged(*tracks(source))
    say(len(lines), 'lines,', round(sum(len(line) for line, _ in lines) * STEP / 1000), 'km')
    result = {'main': [], 'other': []}
    for line, second in lines:
        for is_main, part in split(line, second):
            if len(part) > 1:
                result['main' if is_main and len(part) * STEP > 3000 else 'other'].append(encode(shapely.get_coordinates(shapely.simplify(shapely.linestrings(part), TOLERANCE))))
    target = os.path.join(os.path.dirname(__file__), '..', 'assets', 'railways.json')
    with open(target, 'w') as file:
        json.dump(result, file, indent=0)
    say({k: len(v) for k, v in result.items()}, round(os.path.getsize(target) / 1000), 'KB')
