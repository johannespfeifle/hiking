#!/usr/bin/env python3
"""Step 2: rock drawing for the Alps outside Switzerland and for Italy, and contour lines for all of Italy, as vector tiles.

usage: tiles.py --all | tiles.py --list | tiles.py 546/362 ...
The numbers are squares of zoom 10. "--all" makes those in blocks.txt, or writes that file first with all there are. Writes out/{z}/{x}/{y}.pbf

Rocks are drawn in the Swiss manner: a line along the upper edge of each cliff with strokes hanging from it, and more strokes on
the shaded side. Switzerland and its border ranges are left out, because swisstopo has its own drawing of them as open data.
Heights: TINITALY in Italy, RGE ALTI of IGN in France, Terrain Tiles elsewhere.

Zoom 13 is the last one, the map enlarges it. Layers: contour (ele, rock: 1 on rock, far: 1 only below zoom 14, where France has its
own lines) and rock (w: 1 to 3 how strong, far: 1 for the longer strokes below zoom 14).
"""

import sys, os, io, math, time, zlib, gzip, glob, subprocess, urllib.error, collections, concurrent.futures as cf, urllib.request
import numpy as np, shapely, contourpy, rasterio, rasterio.features, pyarrow.parquet as pq
from rasterio.windows import Window
from scipy.ndimage import map_coordinates, gaussian_filter as G, binary_dilation, binary_erosion
from pyproj import Transformer
from PIL import Image
from mapbox_vector_tile.Mapbox import vector_tile_pb2 as pb

Z = 13
N = 2**Z
P = 320
M = 40
K = 8  # grid points per tile, margin, tiles per block side
OUT = os.environ.get('OUT', 'out')
tx = lambda l: (l + 180) / 360 * N
ty = lambda l: (1 - np.arcsinh(np.tan(np.radians(l))) / math.pi) / 2 * N
lon = lambda x: x / N * 360 - 180
lat = lambda y: np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / N))))
to = lambda g: shapely.transform(g, lambda q: np.column_stack([tx(q[:, 0]), ty(q[:, 1])]))


def borders():
    t = pq.read_table('land/country.parquet')
    area = shapely.box(5, 35.3, 18.7, 48.1)
    found = {
        c: to(shapely.simplify(shapely.intersection(shapely.from_wkb(g), area), 0.0003))
        for c, g in zip(t['country'].to_pylist(), t['geometry'].to_pylist())
        if c in ('CH', 'IT', 'AT', 'FR', 'DE', 'SI', 'LI', 'SM', 'VA')
    }
    # Two small countries inside of Italy, which its heights cover too.
    found['IT'] = shapely.union_all([found['IT'], *(found.pop(c) for c in ('SM', 'VA') if c in found)])
    return found


B = borders()


def get(url, path, tries=4):
    f = f'cache/{path}'
    if os.path.exists(f):
        return open(f, 'rb').read()
    for i in range(tries):
        try:
            b = urllib.request.urlopen(url, timeout=30).read()
            break
        except urllib.error.HTTPError as e:
            if e.code in (404, 403):
                b = b''
                break
            time.sleep(1 + i)
        except Exception:
            time.sleep(1 + i)
    else:
        raise IOError(url)
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f + f'.{os.getpid()}', 'wb').write(b)
    os.replace(f + f'.{os.getpid()}', f)
    return b


pool = cf.ThreadPoolExecutor(12)


def mosaic(keys, load, size=256):
    xs = [k[0] for k in keys]
    ys = [k[1] for k in keys]
    x0, y0 = min(xs), min(ys)
    a = np.full(((max(ys) - y0 + 1) * size, (max(xs) - x0 + 1) * size), np.nan, np.float32)
    for (x, y), t in zip(keys, pool.map(load, keys)):
        if t is not None:
            a[(y - y0) * size : (y - y0 + 1) * size, (x - x0) * size : (x - x0 + 1) * size] = t
    return a, x0, y0


def terrarium(gx, gy, z=13):
    f = 2 ** (z - Z)
    X, Y = gx * f, gy * f

    def load(k):
        b = get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{k[0]}/{k[1]}.png', f't/{z}-{k[0]}-{k[1]}')
        if not b:
            return None
        q = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(np.float32)
        return q[..., 0] * 256 + q[..., 1] + q[..., 2] / 256 - 32768

    a, x0, y0 = mosaic([(x, y) for x in range(int(X[0]), int(X[-1]) + 1) for y in range(int(Y[0]), int(Y[-1]) + 1)], load)
    yy, xx = np.meshgrid((Y - y0) * 256 - 0.5, (X - x0) * 256 - 0.5, indexing='ij')
    return map_coordinates(a, [yy, xx], order=1, mode='nearest')


def ign(gx, gy, z=13):
    r = 180 / 2**z
    X = (lon(gx) + 180) / r
    Y = (90 - lat(gy)) / r

    def load(k):
        b = get(
            'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES&STYLE=normal'
            f'&FORMAT=image/x-bil;bits=32&TILEMATRIXSET=WGS84G&TILEMATRIX={z}&TILEROW={k[1]}&TILECOL={k[0]}',
            f'i/{z}-{k[0]}-{k[1]}',
        )
        if not b:
            return None
        if len(b) != 262144:
            b = zlib.decompress(b)
        q = np.frombuffer(b, '<f4').reshape(256, 256).copy()
        q[q < -500] = np.nan
        return q

    a, x0, y0 = mosaic(
        [(x, y) for x in range(int(X.min()), int(X.max()) + 1) for y in range(int(Y.min()), int(Y.max()) + 1)], load
    )
    yy, xx = np.meshgrid((Y - y0) * 256 - 0.5, (X - x0) * 256 - 0.5, indexing='ij')
    return map_coordinates(a, [yy, xx], order=1, mode='constant', cval=np.nan)


def tinitaly(gx, gy):
    LL, TT = np.meshgrid(lon(gx[[0, *range(8, len(gx) - 1, 8), -1]]), lat(gy[[0, *range(8, len(gy) - 1, 8), -1]]))
    e, n = Transformer.from_crs(4326, 32632, always_xy=True).transform(LL, TT)
    # The change of coordinates is smooth, so every eighth point is enough.
    ix = np.interp(np.arange(len(gx)), [0, *range(8, len(gx) - 1, 8), len(gx) - 1], np.arange(LL.shape[1]))
    iy = np.interp(np.arange(len(gy)), [0, *range(8, len(gy) - 1, 8), len(gy) - 1], np.arange(LL.shape[0]))
    I = np.meshgrid(iy, ix, indexing='ij')
    e = map_coordinates(e, I, order=1)
    n = map_coordinates(n, I, order=1)
    out = np.full(e.shape, np.nan, np.float32)
    for f in glob.glob('tif/*.tif'):
        with rasterio.open(f) as d:
            b = d.bounds
            if b.left > e.max() or b.right < e.min() or b.bottom > n.max() or b.top < n.min():
                continue
            c, r = (~d.transform) * (e, n)
            c0, c1 = max(0, int(c.min()) - 2), min(d.width, int(c.max()) + 3)
            r0, r1 = max(0, int(r.min()) - 2), min(d.height, int(r.max()) + 3)
            if c1 - c0 < 3 or r1 - r0 < 3:
                continue
            a = d.read(1, window=Window(c0, r0, c1 - c0, r1 - r0)).astype(np.float32)
            a[(a < -90) | (a == (d.nodata if d.nodata is not None else -9999))] = np.nan
            v = map_coordinates(a, [r - r0 - 0.5, c - c0 - 0.5], order=1, mode='constant', cval=np.nan)
            out = np.where(np.isnan(out), v, out)
    return out


# --- writing vector tiles
def varint(v):
    v = v.astype(np.uint64)
    n = np.ones(len(v), int)
    for k in range(1, 5):
        n += v >= (1 << (7 * k))
    pos = np.r_[0, n.cumsum()]
    out = np.zeros(pos[-1], np.uint8)
    for k in range(5):
        m = n > k
        out[pos[:-1][m] + k] = ((v[m] >> np.uint64(7 * k)) & np.uint64(127)).astype(np.uint8) | np.where(
            n[m] > k + 1, 128, 0
        ).astype(np.uint8)
    return out.tobytes()


one = lambda n: varint(np.array([n]))
field = lambda k, b: one(k << 3 | 2) + one(len(b)) + b


def lines(coords, sizes):
    """Many lines as one geometry. coords: whole numbers, sizes: points of each line."""
    d = np.diff(np.vstack([[0, 0], coords]), axis=0)
    zz = ((d << 1) ^ (d >> 31)).astype(np.int64)
    start = np.r_[0, np.cumsum(sizes)[:-1]]
    n = len(coords)
    extra = np.zeros(n, int)
    extra[start] = 1
    extra[start + 1] += 1
    at = np.arange(n) * 2 + np.cumsum(extra)
    out = np.empty(2 * n + 2 * len(sizes), np.int64)
    out[at] = zz[:, 0]
    out[at + 1] = zz[:, 1]
    out[at[start] - 1] = 9
    out[at[start + 1] - 1] = ((sizes - 1) << 3) | 2
    return varint(out)


class Layer:
    def __init__(s, name):
        s.name = name
        s.f = []
        s.keys = []
        s.vals = []

    def add(s, props, geom):
        t = []
        for k, v in props.items():
            if k not in s.keys:
                s.keys.append(k)
            if v not in s.vals:
                s.vals.append(v)
            t += [s.keys.index(k), s.vals.index(v)]
        s.f.append(field(2, field(2, varint(np.array(t))) + one(3 << 3) + one(2) + field(4, geom)))

    def bytes(s):
        return field(
            3,
            one(15 << 3)
            + one(2)
            + field(1, s.name.encode())
            + b''.join(s.f)
            + b''.join(field(3, k.encode()) for k in s.keys)
            + b''.join(field(4, one(5 << 3) + one(v)) for v in s.vals)
            + one(5 << 3)
            + one(4096),
        )


# --- the drawing
def smooth(z, s):
    """Blur that ignores gaps."""
    ok = np.isfinite(z)
    return G(np.where(ok, z, 0), s) / np.maximum(G(ok.astype(np.float32), s), 1e-3)


def pick(f, x, y, x0, y0):
    return f[
        np.clip(np.round((y - y0) * P).astype(int), 0, f.shape[0] - 1),
        np.clip(np.round((x - x0) * P).astype(int), 0, f.shape[1] - 1),
    ]


def drawing(h, raw, inrock, inscree, land, cell, gx, gy, rng):
    x0, y0 = gx[0], gy[0]
    ground = cell * P
    dy, dx = np.gradient(h, cell)
    slope = np.degrees(np.arctan(np.hypot(dx, dy))).astype(np.float32)
    wy, wx = np.gradient(smooth(raw, 4), cell)
    L = np.array([-1, -1, 1.1])
    L /= np.linalg.norm(L)
    light = (-wx * L[0] - wy * L[1] + L[2]) / np.sqrt(1 + wx**2 + wy**2)
    shade = np.clip((0.62 - light) / 0.62, 0, 1)
    steep = ((slope > 46) & ~inscree | (inrock & (slope > 40))) & land
    ok = ~inscree & (inrock | (slope > 46)) & land
    T0 = 42
    sy, sx = np.gradient(slope)
    out = []
    at = lambda f, x, y: pick(f, x, y, x0, y0)

    def fall(x, y, length, stop):
        """Strokes that follow the slope down and end where the cliff ends."""
        q = [np.c_[x, y]]
        on = np.ones(len(x), bool)
        n = np.zeros(len(x), int)
        for k in range(4):
            p = q[-1]
            d = -np.c_[at(dx, *p.T), at(dy, *p.T)]
            m = np.hypot(*d.T)
            on &= (m >= 0.3) & ((k == 0) | (at(slope, *p.T) >= stop))
            d = d / np.maximum(m, 1e-6)[:, None] + rng.normal(0, 0.13, (len(p), 2))
            q.append(np.where(on[:, None], p + d * (length / 4)[:, None], p))
            n += on
        return np.stack([q[0], q[-1]], 1), n > 1

    for size, name in ((1, 'near'), (2, 'far')):
        m = size / ground
        for l in contourpy.contour_generator(gx, gy, np.where(ok, slope, 0)).lines(T0):
            if len(l) < 8:
                continue
            up = (at(sx, *l.T) * -at(dx, *l.T) + at(sy, *l.T) * -at(dy, *l.T)) > 0
            d = np.r_[0, np.hypot(*np.diff(l, axis=0).T).cumsum()]
            e = np.diff(np.r_[0, up.astype(int), 0])
            for a, b in zip(np.flatnonzero(e == 1), np.flatnonzero(e == -1)):
                if b - a < 4 or d[b - 1] - d[a] < 28 * m:
                    continue
                run = l[a:b]
                s = float(at(shade, *run.T).mean())
                if s > 0.12 or rng.random() < 0.45:
                    out.append(
                        (
                            name,
                            2 if s > 0.4 else 1,
                            shapely.get_coordinates(
                                shapely.simplify(shapely.LineString(run), 2.5 / ground * (1 if size == 1 else 2))
                            )[None],
                        )
                    )
                pos = d[a] + np.cumsum(rng.uniform(7, 15, int((d[b - 1] - d[a]) / (7 * (1.75 - s) * m)) + 1)) * (1.75 - s) * m
                pos = pos[pos < d[b - 1]]
                x, y = np.interp(pos, d, l[:, 0]), np.interp(pos, d, l[:, 1])
                sh = at(shade, x, y)
                k = rng.random(len(x)) <= 0.3 + 0.9 * sh
                if k.any():
                    hang.append((x[k], y[k], rng.uniform(13, 33, k.sum()) * (0.6 + 0.7 * sh[k]) * m, sh[k]))
        if hang:
            x, y, ln, sh = (np.concatenate(v) for v in zip(*hang))
            q, k = fall(x, y, ln, 37)
            hang.clear()
            for w, c in ((1, sh <= 0.3), (2, (sh > 0.3) & (sh <= 0.6)), (3, sh > 0.6)):
                out.append((name, w, q[k & c]))
        gap, length = 12 * m, 25 * m
        ys = np.arange(gy[M] - 0.03, gy[-M], length * 0.75)
        xs = np.arange(gx[M] - 0.03, gx[-M], gap)
        for part in np.array_split(ys, 8):
            x, y = (v.ravel() for v in np.meshgrid(xs, part))
            x = x + rng.uniform(-0.5, 0.5, len(x)) * gap
            y = y + rng.uniform(-0.5, 0.5, len(x)) * length
            k = at(steep, x, y) & (at(slope, x, y) > T0)
            x, y = x[k], y[k]
            sh = at(shade, x, y)
            k = rng.random(len(x)) < np.clip(sh - 0.2, 0, 0.66)
            x, y, sh = x[k], y[k], sh[k]
            q, k = fall(x, y, length * rng.uniform(0.5, 1.2, len(x)), 38)
            for w, c in ((1, sh <= 0.62), (2, sh > 0.62)):
                out.append((name, w, q[k & c]))
    return out, steep


hang = []


def contours(h, step, skip, mask, bare, gx, gy, tol, least):
    """Contour lines as (height, on rock, points)."""
    out = []
    g = contourpy.contour_generator(gx, gy, np.ma.array(h, mask=mask))
    lo, hi = np.nanmin(h[~mask]) if (~mask).any() else 0, np.nanmax(h[~mask]) if (~mask).any() else 0
    for e in range(int(lo // step + 1) * step, int(hi) + 1, step):
        if skip and e % skip == 0:
            continue
        ls = [l for l in g.lines(e) if len(l) > least]
        for l in ls:
            on = pick(bare, l[:, 0], l[:, 1], gx[0], gy[0])
            cut = np.flatnonzero(np.diff(on.astype(int))) + 1
            # Short changes between rock and grass would only make the line flicker.
            cut = [c for i, c in enumerate(cut) if c - (cut[i - 1] if i else 0) > 14]
            for a, b in zip([0, *cut], [*cut, len(l)]):
                q = l[max(0, a - 1) : b]
                if len(q) > 1:
                    out.append((e, int(on[a:b].mean() > 0.5), q))
    if out:
        s = shapely.simplify([shapely.LineString(q) for *_, q in out], tol)
        out = [(e, r, g) for (e, r, _), g in zip(out, s)]
    return out


def swiss(tiles):
    """Where the Swiss map already has its own rock drawing, at zoom 13 and 14, as points."""

    def pts(z, x, y):
        b = get(f'https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.relief.vt/v1.0.0/{z}/{x}/{y}.pbf', f's/{z}-{x}-{y}')
        if not b:
            return np.empty((0, 2))
        t = pb.tile()
        t.ParseFromString(gzip.decompress(b) if b[:2] == b'\x1f\x8b' else b)
        o = []
        for ly in t.layers:
            if ly.name == 'hachure':
                o += [
                    (
                        (x + ((f.geometry[1] >> 1) ^ -(f.geometry[1] & 1)) / ly.extent) / 2 ** (z - Z),
                        (y + ((f.geometry[2] >> 1) ^ -(f.geometry[2] & 1)) / ly.extent) / 2 ** (z - Z),
                    )
                    for f in ly.features
                ]
        return np.array(o).reshape(-1, 2)

    a = list(pool.map(lambda k: pts(13, *k), tiles))
    a = np.concatenate(a) if a else np.empty((0, 2))
    four = [(2 * x + i, 2 * y + j) for x, y in {(int(x), int(y)) for x, y in a} for i in (0, 1) for j in (0, 1)]
    b = list(pool.map(lambda k: pts(14, *k), four))
    return a, (np.concatenate(b) if b else np.empty((0, 2)))


LAND = None


def rocks(box):
    global LAND
    if LAND is None:
        t = pq.read_table('land/land.parquet')
        k = np.array(t['class'].to_pylist())
        m = np.isin(k, ['bare_rock', 'scree'])
        g = shapely.from_wkb(t['geometry'].to_numpy()[m])
        m2 = shapely.get_type_id(g) >= 3
        LAND = (shapely.STRtree(g[m2]), g[m2], k[m][m2])
    t, g, k = LAND
    i = t.query(box, predicate='intersects')
    return [to(v) for v in g[i][k[i] == 'bare_rock']], [to(v) for v in g[i][k[i] == 'scree']]


def block(X, Y):
    t0 = time.time()
    ax, ay = X * K, Y * K
    gx = ax + np.arange(-M, K * P + M + 1) / P
    gy = ay + np.arange(-M, K * P + M + 1) / P
    T = rasterio.transform.from_origin(gx[0] - 0.5 / P, gy[0] - 0.5 / P, 1 / P, -1 / P)
    shp = (len(gy), len(gx))
    full = shapely.box(gx[0], gy[0], gx[-1], gy[-1])
    raster = lambda gs: (
        rasterio.features.rasterize([(g, 1) for g in gs if not g.is_empty], out_shape=shp, transform=T, dtype=np.uint8).astype(
            bool
        )
        if gs
        else np.zeros(shp, bool)
    )
    here = {k: shapely.intersection(g, full) for k, g in B.items() if k != 'CH' and shapely.intersects(g, full)}
    r, s = rocks(shapely.box(lon(gx[0]), lat(gy[-1]), lon(gx[-1]), lat(gy[0])))
    inrock, inscree = raster(r), raster(s)
    inscree &= ~inrock
    bare = inrock | inscree
    cell = 40075016.7 * math.cos(math.radians(lat(ay + K / 2))) / N / P
    rng = np.random.default_rng(X * 4096 + Y)
    strokes = []
    lines20 = []
    lines100 = []
    for who, area in here.items():
        land = raster([area])
        if not land.any() or (who != 'IT' and not (inrock & land).any()):
            continue
        raw = (tinitaly if who == 'IT' else ign if who == 'FR' else terrarium)(gx, gy)
        good = binary_erosion(np.isfinite(raw), iterations=4, border_value=1)
        if not (good & land).any():
            continue
        h = np.where(np.isfinite(raw), smooth(raw, 0.9 if who in ('IT', 'FR') else 1.3), np.nan)
        fill = np.where(np.isfinite(h), h, np.nanmean(h))
        land &= good
        if (inrock & land).any() or who == 'IT':
            o, steep = drawing(fill, raw, inrock, inscree, land, cell, gx, gy, rng)
            strokes += o
        out = ~binary_dilation(land, iterations=2) | ~np.isfinite(h)
        unit = 1 / (cell * P)
        if who == 'IT':
            lines20 += contours(h, 20, 100, out | (G(steep.astype(np.float32), 1.5) > 0.55), bare, gx, gy, 3 * unit, 12)
        if who in ('IT', 'FR'):
            lines100 += [(e, rk, g, who) for e, rk, g in contours(h, 100, None, out, bare, gx, gy, 3 * unit, 12)]
    n = sum(len(q) for *_, q in strokes)
    if n:
        near = [(x, y) for x in range(ax, ax + K) for y in range(ay, ay + K)]
        c13 = c14 = None
        if shapely.distance(B['CH'], full) < K:
            has = np.unique(np.concatenate([np.floor(q[:, 0]).astype(int) for *_, q in strokes if len(q)]), axis=0)
            a, b = swiss([tuple(k) for k in has.tolist()])

            def cover(p):
                c = np.zeros(shp, bool)
                if len(p):
                    c[
                        np.clip(((p[:, 1] - gy[0]) * P).astype(int), 0, shp[0] - 1),
                        np.clip(((p[:, 0] - gx[0]) * P).astype(int), 0, shp[1] - 1),
                    ] = 1
                    c = binary_dilation(c, iterations=int(110 / cell))
                return c

            c13, c14 = cover(a), cover(b)
    # Cut into tiles
    made = collections.Counter()
    at = lambda f, q: pick(f, q[:, 0, 0], q[:, 0, 1], gx[0], gy[0])
    bins = collections.defaultdict(list)
    for name, w, q in strokes:
        if not len(q):
            continue
        c = c13 if name == 'far' else c14
        if c is not None:
            q = q[~at(c, q)]
        if not len(q):
            continue
        lo = np.floor(q.min(1) - 0.004).astype(int)
        hi = np.floor(q.max(1) + 0.004).astype(int)
        if len(q) == 1:
            for x in range(lo[0, 0], hi[0, 0] + 1):
                for y in range(lo[0, 1], hi[0, 1] + 1):
                    bins[x, y, name, w].append(q)
            continue
        for ox in (0, 1):
            for oy in (0, 1):
                m = ((hi[:, 0] - lo[:, 0]) >= ox) & ((hi[:, 1] - lo[:, 1]) >= oy)
                k = lo[m] + [ox, oy]
                if m.any():
                    code = k[:, 0] * 100000 + k[:, 1]
                    o = np.argsort(code, kind='stable')
                    u, i = np.unique(code[o], return_index=True)
                    for c_, part in zip(u, np.split(q[m][o], i[1:])):
                        bins[int(c_) // 100000, int(c_) % 100000, name, w].append(part)

    def cut(items, z, least=0):
        """Contours for the tiles of one zoom, as {tile: [(properties, geometry)]}."""
        f = 2 ** (Z - z)
        res = collections.defaultdict(list)
        if not items:
            return res
        g = np.array([i[2] for i in items], object)
        tree = shapely.STRtree(g)
        for x in range(ax // f, (ax + K - 1) // f + 1):
            for y in range(ay // f, (ay + K - 1) // f + 1):
                b = ((x - 0.012) * f, (y - 0.012) * f, (x + 1.012) * f, (y + 1.012) * f)
                i = tree.query(shapely.box(*b), predicate='intersects')
                group = collections.defaultdict(list)
                for j, c in zip(i, shapely.clip_by_rect(g[i], *b)):
                    for p in shapely.get_parts(c):
                        if shapely.get_type_id(p) == 1 and p.length > least:
                            q = np.round((shapely.get_coordinates(p) / f - [x, y]) * 4096).astype(int)
                            q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
                            if len(q) > 1:
                                e, rk, *who = items[j][:2] + items[j][3:]
                                group[e, rk, who == ['FR']].append(q)
                for (e, rk, fr), qs in sorted(group.items()):
                    res[x, y].append(
                        (
                            {'ele': e, **({'rock': 1} if rk else {}), **({'far': 1} if fr else {})},
                            lines(np.vstack(qs), np.array([len(q) for q in qs])),
                        )
                    )
        return res

    T13 = cut([(*i, 'IT') for i in lines20] + lines100, 13)
    files = {}
    for x in range(ax, ax + K):
        for y in range(ay, ay + K):
            ls = []
            if (x, y) in T13:
                l = Layer('contour')
                [l.add(*f) for f in T13[x, y]]
                ls.append(l)
                made['contour'] += sum(len(f) for f in l.f)
            l = Layer('rock')
            for name in ('near', 'far'):
                for w in (1, 2, 3):
                    qs = bins.get((x, y, name, w))
                    if not qs:
                        continue
                    q3 = [q for q in qs if q.shape[1] == 2]
                    rest = [q[0] for q in qs if q.shape[1] != 2]
                    c = []
                    n_ = []
                    if q3:
                        q = np.round((np.concatenate(q3) - [x, y]) * 4096).astype(int)
                        row = q[:, 0, 1] // 48
                        o = np.lexsort((np.where(row % 2, -q[:, 0, 0], q[:, 0, 0]), row))
                        q = q[o]
                        c.append(q.reshape(-1, 2))
                        n_.append(np.full(len(q), 2))
                    for q in rest:
                        q = np.round((q - [x, y]) * 4096).astype(int)
                        c.append(q)
                        n_.append([len(q)])
                    l.add({'w': w, **({'far': 1} if name == 'far' else {})}, lines(np.vstack(c), np.concatenate(n_)))
            if l.f:
                ls.append(l)
                made['rock'] += sum(len(f) for f in l.f)
            if ls:
                files[13, x, y] = b''.join(l.bytes() for l in ls)
    if lines100:
        for z, tol in ((12, 12),):
            it = [(e, rk, g, who) for (e, rk, _, who), g in zip(lines100, shapely.simplify([i[2] for i in lines100], tol * unit))]
            for (x, y), fs in cut(it, z, 0.05 * (13 - z)).items():
                l = Layer('contour')
                [l.add(*f) for f in fs]
                files[z, x, y] = l.bytes()
                made[f'z{z}'] += len(files[z, x, y])
    for (z, x, y), b in files.items():
        os.makedirs(f'{OUT}/{z}/{x}', exist_ok=True)
        open(f'{OUT}/{z}/{x}/{y}.pbf', 'wb').write(b)
    print(
        f'{X}/{Y}',
        ','.join(here),
        'strokes',
        n,
        {k: v // 1024 for k, v in made.items()},
        'KB',
        len(files),
        'files',
        round(time.time() - t0, 1),
        's',
        flush=True,
    )


def blocks():
    """All squares with rock, and all of Italy. The largest come first, so that all processes end at about the same time."""
    t = pq.read_table('land/land.parquet')
    g = shapely.from_wkb(t['geometry'].to_numpy()[np.array(t['class'].to_pylist()) == 'bare_rock'])
    g = g[shapely.get_type_id(g) >= 3]
    c = shapely.centroid(g)
    km2 = shapely.area(g) * 111.3**2 * np.cos(np.radians(shapely.get_y(c)))
    c = to(c)
    rock = collections.Counter()
    for n, b in B.items():
        if n in ('CH', 'IT'):
            continue
        shapely.prepare(b)
        i = shapely.contains(b, c)
        for x, y, v in zip((shapely.get_x(c[i]) // K).astype(int), (shapely.get_y(c[i]) // K).astype(int), km2[i]):
            rock[x, y] += v
    found = {q for q, v in rock.items() if v > 0.15}
    for x in range(int(tx(6.5) // K), int(tx(18.6) // K) + 1):
        for y in range(int(ty(47.2) // K), int(ty(35.4) // K) + 1):
            if shapely.intersects(B['IT'], shapely.box(x * K, y * K, x * K + K, y * K + K)):
                found.add((x, y))
    return [f'{x}/{y}' for x, y in sorted(found, key=lambda q: -rock[q])]


if __name__ == '__main__':
    if sys.argv[1] in ('--all', '--list'):
        if not os.path.exists('blocks.txt') or sys.argv[1] == '--list':
            open('blocks.txt', 'w').write('\n'.join(blocks()))
        todo = open('blocks.txt').read().split()
        print(len(todo), 'squares', flush=True)
        if sys.argv[1] == '--list':
            sys.exit()
        # New processes now and then, because each keeps what it has loaded.
        run = lambda part: subprocess.run([sys.executable, __file__, *part], check=True)
        with cf.ThreadPoolExecutor(os.cpu_count()) as p:
            list(p.map(run, [todo[i : i + 8] for i in range(0, len(todo), 8)]))
    else:
        for a in sys.argv[1:]:
            block(*map(int, a.split('/')))
