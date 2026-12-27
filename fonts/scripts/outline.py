"""Glyph outlines as components: one outer contour with the holes in it (a letter body, a dot, a mark)."""
import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen

TINY = 2000          # square units: specks left by the tracing of the printed fonts


def _flatten(gs, name, n=5):
    pen = DecomposingRecordingPen(gs)
    gs[name].draw(pen)
    out, cur = [], []
    for op, a in pen.value:
        if op == "moveTo":
            cur = [a[0]]
        elif op == "lineTo":
            cur.append(a[0])
        elif op == "qCurveTo":
            p = list(a)
            if p[-1] is None:                        # a closed contour with no on-curve point
                p = p[:-1]
                start = ((p[0][0] + p[-1][0]) / 2, (p[0][1] + p[-1][1]) / 2)
                cur, p = [start], p + [start]
            prev, off, end = cur[-1], p[:-1], p[-1]
            for k, o in enumerate(off):
                nx = end if k == len(off) - 1 else ((o[0] + off[k + 1][0]) / 2, (o[1] + off[k + 1][1]) / 2)
                for t in np.linspace(0, 1, n)[1:]:
                    cur.append(tuple((1 - t) ** 2 * prev[i] + 2 * (1 - t) * t * o[i] + t * t * nx[i] for i in (0, 1)))
                prev = nx
        elif op == "curveTo":
            p0, (c1, c2, e) = cur[-1], a
            for t in np.linspace(0, 1, n + 1)[1:]:
                cur.append(tuple((1 - t) ** 3 * p0[i] + 3 * (1 - t) ** 2 * t * c1[i] + 3 * (1 - t) * t * t * c2[i]
                                 + t ** 3 * e[i] for i in (0, 1)))
        else:
            if len(cur) > 2:
                out.append(np.array(cur))
            cur = []
    return out


def _area(p):
    x, y = p[:, 0], p[:, 1]
    return abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2


def _inside(pt, poly):
    x, y = pt
    px, py = poly[:, 0], poly[:, 1]
    qx, qy = np.roll(px, -1), np.roll(py, -1)
    m = (py > y) != (qy > y)
    with np.errstate(all="ignore"):
        xi = (qx - px) * (y - py) / (qy - py) + px
    return bool((m & (x < xi)).sum() % 2)


def _box(p):
    return p[:, 0].min(), p[:, 1].min(), p[:, 0].max(), p[:, 1].max()


def components(gs, name):
    """[{poly, box, area, holes}].  Nesting is found by containment: the printed fonts do not keep to one
    contour direction."""
    c = [p for p in _flatten(gs, name) if _area(p) > TINY]
    ar, bb, n = [_area(p) for p in c], [_box(p) for p in c], len(c)
    par = [[j for j in range(n) if j != i and ar[j] > ar[i]
            and bb[j][0] <= bb[i][0] and bb[j][1] <= bb[i][1] and bb[j][2] >= bb[i][2] and bb[j][3] >= bb[i][3]
            and _inside(c[i][0], c[j])] for i in range(n)]
    holes = {i: 0 for i in range(n) if len(par[i]) % 2 == 0}
    net = dict((i, ar[i]) for i in holes)
    for i in range(n):
        if i not in holes:
            o = min(par[i], key=lambda k: ar[k])
            if o in holes:
                holes[o] += 1
                net[o] -= ar[i]
    return [dict(poly=c[i], box=bb[i], area=net[i], holes=holes[i]) for i in holes]
