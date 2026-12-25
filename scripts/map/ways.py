#!/usr/bin/env python3
"""Step 3: adds trails and field tracks to the tiles of zoom 13, and copies all of them: ways.py path/to/hiking-map

The worldwide map data leaves most of them out below zoom 14. Switzerland and Germany have them in their own data.
"""

import multiprocessing as mp, os, sys, time
import numpy as np, shapely, pyarrow.parquet as pq
import tiles as t

T0 = time.time()
BL = open('blocks.txt').read().split()
near = shapely.union_all(
    [shapely.box(*(v * 8 - 0.1 for v in q), *(v * 8 + 8.1 for v in q)) for q in (tuple(map(int, b.split('/'))) for b in BL)]
)
skip = shapely.union_all([t.B[c] for c in ('CH', 'DE') if c in t.B])
shapely.prepare(skip)
shapely.prepare(near)
G = []
C = []
# In portions, and only what is needed, because all ways of the region do not fit into the memory
for r in pq.ParquetFile('land/ways.parquet').iter_batches(150000, columns=['class', 'tunnel', 'geometry']):
    k = ~np.array(r['tunnel'].to_pylist())
    v = shapely.from_wkb(r['geometry'].to_numpy(zero_copy_only=False)[k])
    v = shapely.transform(v, lambda q: np.column_stack([t.tx(q[:, 0]), t.ty(q[:, 1])]))
    m = shapely.intersects(near, v) & ~shapely.contains_properly(skip, v)
    G.append(shapely.simplify(v[m], 4 / 3370, preserve_topology=False))
    C.append(np.array(r['class'].to_pylist())[k][m] == 'track')
    del v
g = np.concatenate(G)
cls = np.where(np.concatenate(C), 'track', 'path')
del G, C
tree = shapely.STRtree(g)
print('read', len(g), round(time.time() - T0), flush=True)


def block(a):
    X, Y = map(int, a.split('/'))
    ax, ay = X * 8, Y * 8
    size = 0
    i = tree.query(shapely.box(ax, ay, ax + 8, ay + 8), predicate='intersects')
    if not len(i):
        return 0
    s = g[i]
    k = cls[i]
    tr = shapely.STRtree(s)
    for x in range(ax, ax + 8):
        for y in range(ay, ay + 8):
            b = (x - 0.01, y - 0.01, x + 1.01, y + 1.01)
            j = tr.query(shapely.box(*b), predicate='intersects')
            if not len(j):
                continue
            c = shapely.clip_by_rect(s[j], *b)
            l = t.Layer('way')
            for name in ('track', 'path'):
                p = shapely.get_parts(c[k[j] == name])
                p = p[(shapely.get_type_id(p) == 1) & (shapely.length(p) > 8 / 3370)]
                if not len(p):
                    continue
                q, o = shapely.get_coordinates(p, return_index=True)
                q = np.round((q - [x, y]) * 4096).astype(int)
                same = np.r_[False, (np.diff(o) == 0) & ~np.any(np.diff(q, axis=0) != 0, axis=1)]
                q, o = q[~same], o[~same]
                z = np.bincount(o, minlength=len(p))
                ok = z > 1
                m = ok[o]
                q = q[m]
                z = z[ok]
                if len(z):
                    names(l, name, t.lines(q, z))
            if l.f:
                d = l.bytes()
                size += len(d)
                os.makedirs(f'out-ways/13/{x}', exist_ok=True)
                open(f'out-ways/13/{x}/{y}.pbf', 'wb').write(d)
    return size


def names(l, name, geom):
    """Text values need another kind of value than the heights in tiles.py."""
    if 'class' not in l.keys:
        l.keys.append('class')
    if name not in l.vals:
        l.vals.append(name)
    l.f.append(t.field(2, t.field(2, t.varint(np.array([0, l.vals.index(name)]))) + t.one(3 << 3) + t.one(2) + t.field(4, geom)))


def out(s):
    return t.field(
        3,
        t.one(15 << 3)
        + t.one(2)
        + t.field(1, s.name.encode())
        + b''.join(s.f)
        + b''.join(t.field(3, k.encode()) for k in s.keys)
        + b''.join(t.field(4, t.field(1, v.encode())) for v in s.vals)
        + t.one(5 << 3)
        + t.one(4096),
    )


t.Layer.bytes = out
if __name__ == '__main__':
    target = sys.argv[1]
    with mp.get_context('fork').Pool(2) as p:
        n = list(p.imap_unordered(block, BL, 4))
    print('ways', round(sum(n) / 1e6, 1), 'MB', round(time.time() - T0), 's')
    files = size = 0
    # Layers of a vector tile can simply follow each other.
    for z, x, y in {tuple(f.split('/')[-3:]) for d in ('out', 'out-ways') for f in t.glob.glob(d + '/*/*/*.pbf')}:
        b = b''.join(open(f'{d}/{z}/{x}/{y}', 'rb').read() for d in ('out', 'out-ways') if os.path.exists(f'{d}/{z}/{x}/{y}'))
        os.makedirs(f'{target}/{z}/{x}', exist_ok=True)
        open(f'{target}/{z}/{x}/{y}', 'wb').write(b)
        files += 1
        size += len(b)
    print(files, 'files', round(size / 1e6, 1), 'MB')
