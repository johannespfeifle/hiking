#!/usr/bin/env python3
"""Letters of our own map as distance fields, in the format of MapLibre: letters.py path/to/noto-sans/files path/to/public/map/letters

The font is Noto Sans, narrowed, from the package @fontsource-variable/noto-sans (SIL Open Font License 1.1).
"""

import os, sys, io, numpy as np
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt as edt

D = sys.argv[1] + '/noto-sans-%s-wdth-%s.woff2'
S = 8
SIZE = 24
BUF = 3
R = 8
out = sys.argv[2]


def one(n):
    b = b''
    while n > 127:
        b += bytes([n & 127 | 128])
        n >>= 7
    return b + bytes([n])


field = lambda k, b: one(k << 3 | 2) + one(len(b)) + b
zz = lambda v: one((v << 1) ^ (v >> 31) if v >= 0 else ((-v) << 1) - 1)


def glyph(font, ch, adv, asc):
    big = SIZE * S
    l, t, r, b = font.getbbox(ch, anchor='ls')
    m = one(1 << 3) + one(ord(ch))
    a = one(7 << 3) + one(round(adv))
    if r <= l or b <= t:
        return m + one(3 << 3) + one(0) + one(4 << 3) + one(0) + one(5 << 3) + zz(0) + one(6 << 3) + zz(0) + a
    # A frame on whole pixels of the small size
    L, T, RR, BB = (int(np.floor(l / S)), int(np.floor(t / S)), int(np.ceil(r / S)), int(np.ceil(b / S)))
    w, h = RR - L, BB - T
    im = Image.new('L', ((w + 2 * BUF) * S, (h + 2 * BUF) * S))
    ImageDraw.Draw(im).text(((BUF - L) * S, (BUF - T) * S), ch, font=font, fill=255, anchor='ls')
    q = np.asarray(im) > 127
    d = (
        (np.where(q, -edt(q) + 0.5, edt(~q) - 0.5) / S)
        .reshape(h + 2 * BUF, S, w + 2 * BUF, S)[:, S // 2 - 1 : S // 2 + 1, :, S // 2 - 1 : S // 2 + 1]
        .mean((1, 3))
    )
    v = np.clip(np.round(255 - 255 * (d / R + 0.25)), 0, 255).astype(np.uint8)
    return (
        m
        + field(2, v.tobytes())
        + one(3 << 3)
        + one(w)
        + one(4 << 3)
        + one(h)
        + one(5 << 3)
        + zz(L)
        + one(6 << 3)
        + zz(-T - asc)
        + a
    )


for name, src, wg in (('Regular', 'normal', 430), ('Bold', 'normal', 690), ('Italic', 'italic', 430)):
    chars = {}
    for sub in ('latin', 'latin-ext', 'cyrillic', 'greek'):
        p = D % (sub, src)
        if not os.path.exists(p):
            continue
        f = instancer.instantiateVariableFont(TTFont(p), {'wght': wg, 'wdth': 79})
        f.flavor = None
        o = io.BytesIO()
        f.save(o)
        o.seek(0)
        font = ImageFont.truetype(o, SIZE * S, layout_engine=ImageFont.Layout.BASIC)
        upm = f['head'].unitsPerEm
        cm = f.getBestCmap()
        for c in cm:
            chars.setdefault(c, (font, f['hmtx'][cm[c]][0] * SIZE / upm))
    os.makedirs(f'{out}/Map {name}', exist_ok=True)
    n = 0
    for start in range(0, 8960, 256):
        g = [field(3, glyph(chars[c][0], chr(c), chars[c][1], 26)) for c in range(start, start + 256) if c in chars and c >= 32]
        if start > 1279 and not g:
            continue
        b = field(1, field(1, f'Map {name}'.encode()) + field(2, f'{start}-{start+255}'.encode()) + b''.join(g))
        open(f'{out}/Map {name}/{start}-{start+255}.pbf', 'wb').write(b)
        n += len(b)
    print(name, len(chars), n // 1024, 'KB', sorted(os.listdir(f'{out}/Map {name}')), flush=True)
