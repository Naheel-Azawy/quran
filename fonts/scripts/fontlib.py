"""Shared helpers for the me_quran audit and patch scripts."""
import re, sys
from paths import *
import numpy as np
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from PIL import Image, ImageDraw, ImageChops

STOP = "ۖۗۘۙۚۛۜ"
SCALE = 8          # font units per raster pixel
TASHKEEL = "ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ"
LAM_RE = re.compile(f"ل([{TASHKEEL}ء]*)ـ([{TASHKEEL}ءـ]*)([اأإآٱ])")
DROP = re.compile("[ـءٕٔ]")


def lam_fix(text):
    """Port of render.js lam/tatweel/alef rewrite (full text)."""
    return LAM_RE.sub(lambda m: "ل" + DROP.sub("", m[1]) + "ء" + DROP.sub("", m[2]) + m[3], text)


def corpus_words(path):
    """Words as the page shows them: stop-sign tokens glued to the previous word."""
    words = {}
    for line in open(path, encoding="utf8"):
        p = line.rstrip("\n").split("|", 2)
        if len(p) != 3:
            continue
        out = []
        for tok in p[2].split():
            if out and all(c in STOP for c in tok):
                out[-1] += tok
            else:
                out.append(tok)
        for w in out:
            w = lam_fix(w)
            words.setdefault(w, p[0] + ":" + p[1])
    return words


class Shaper:
    def __init__(self, path):
        """path: file name, or an in-memory TTFont."""
        import io
        if isinstance(path, TTFont):
            buf = io.BytesIO(); path.save(buf); data = buf.getvalue()
            self.tt = TTFont(io.BytesIO(data))
        else:
            data = open(path, "rb").read()
            self.tt = TTFont(path)
        self.hbfont = hb.Font(hb.Face(data))
        self.gs = self.tt.getGlyphSet()
        self.order = self.tt.getGlyphOrder()
        gd = self.tt["GDEF"].table.GlyphClassDef.classDefs
        self.marks = {g for g, c in gd.items() if c == 3}
        self._mask = {}

    def shape(self, text):
        b = hb.Buffer()
        b.add_str(text)
        b.direction = "rtl"
        b.script = "Arab"
        b.language = "ar"
        hb.shape(self.hbfont, b, {})
        res, x = [], 0
        for i, p in zip(b.glyph_infos, b.glyph_positions):
            res.append((self.order[i.codepoint], i.cluster, x + p.x_offset, p.y_offset, p.x_advance))
            x += p.x_advance
        return res, x

    def mask(self, name):
        """Glyph raster: (array bool, xmin, ymin) in font units / SCALE."""
        if name in self._mask:
            return self._mask[name]
        pen = DecomposingRecordingPen(self.gs)
        self.gs[name].draw(pen)
        contours, cur = [], []
        for op, args in pen.value:
            if op == "moveTo":
                cur = [args[0]]
            elif op == "lineTo":
                cur.append(args[0])
            elif op == "qCurveTo":
                pts = list(args)
                if pts[-1] is None:
                    pts = pts[:-1]
                    start = pts[0]
                    pts = pts[1:] + [start]
                p0 = cur[-1]
                offs, end = pts[:-1], pts[-1]
                # expand implied on-curve points
                segs, prev = [], p0
                for k, o in enumerate(offs):
                    nxt = end if k == len(offs) - 1 else ((o[0] + offs[k + 1][0]) / 2, (o[1] + offs[k + 1][1]) / 2)
                    for t in np.linspace(0, 1, 6)[1:]:
                        segs.append(((1 - t) ** 2 * prev[0] + 2 * (1 - t) * t * o[0] + t * t * nxt[0],
                                     (1 - t) ** 2 * prev[1] + 2 * (1 - t) * t * o[1] + t * t * nxt[1]))
                    prev = nxt
                cur.extend(segs)
            elif op == "curveTo":
                p0 = cur[-1]
                c1, c2, e = args
                for t in np.linspace(0, 1, 8)[1:]:
                    cur.append(tuple((1 - t) ** 3 * p0[i] + 3 * (1 - t) ** 2 * t * c1[i] + 3 * (1 - t) * t * t * c2[i] + t ** 3 * e[i] for i in (0, 1)))
            elif op in ("closePath", "endPath"):
                if len(cur) > 2:
                    contours.append(cur)
                cur = []
        if not contours:
            self._mask[name] = None
            return None
        xs = [p[0] for c in contours for p in c]
        ys = [p[1] for c in contours for p in c]
        x0, y0 = int(min(xs) // SCALE) - 1, int(min(ys) // SCALE) - 1
        w, h = int(max(xs) // SCALE) + 2 - x0, int(max(ys) // SCALE) + 2 - y0
        acc = None
        for c in contours:
            im = Image.new("1", (w, h), 0)
            ImageDraw.Draw(im).polygon([((x / SCALE - x0), (h - (y / SCALE - y0))) for x, y in c], fill=1)
            acc = im if acc is None else ImageChops.logical_xor(acc, im)
        arr = np.array(acc, dtype=bool)[::-1]  # row 0 = lowest y
        self._mask[name] = (arr, x0, y0)
        return self._mask[name]

    def placed(self, g):
        """(array, px, py) of glyph record g in absolute raster coordinates, or None."""
        m = self.mask(g[0])
        if m is None:
            return None
        arr, mx, my = m
        return arr, int(round(g[2] / SCALE)) + mx, int(round(g[3] / SCALE)) + my


def overlap(a, b):
    """Pixels shared by two placed masks."""
    if a is None or b is None:
        return 0
    (A, ax, ay), (B, bx, by) = a, b
    x0, x1 = max(ax, bx), min(ax + A.shape[1], bx + B.shape[1])
    y0, y1 = max(ay, by), min(ay + A.shape[0], by + B.shape[0])
    if x0 >= x1 or y0 >= y1:
        return 0
    return int((A[y0 - ay:y1 - ay, x0 - ax:x1 - ax] & B[y0 - by:y1 - by, x0 - bx:x1 - bx]).sum())


def bbox(a):
    A, ax, ay = a
    ys, xs = np.nonzero(A)
    return ax + xs.min(), ay + ys.min(), ax + xs.max(), ay + ys.max()


def ink_distance(a, b):
    """Minimum distance in font units between the ink of two placed masks."""
    from scipy.ndimage import distance_transform_edt
    if a is None or b is None:
        return None
    (A, ax, ay), (B, bx, by) = a, b
    x0, x1 = min(ax, bx), max(ax + A.shape[1], bx + B.shape[1])
    y0, y1 = min(ay, by), max(ay + A.shape[0], by + B.shape[0])
    ca = np.zeros((y1 - y0, x1 - x0), bool); cb = ca.copy()
    ca[ay - y0:ay - y0 + A.shape[0], ax - x0:ax - x0 + A.shape[1]] = A
    cb[by - y0:by - y0 + B.shape[0], bx - x0:bx - x0 + B.shape[1]] = B
    if not ca.any() or not cb.any():
        return None
    d = distance_transform_edt(~ca)
    return float(d[cb].min()) * SCALE
