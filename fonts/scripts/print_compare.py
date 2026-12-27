"""Compare me_quran with the printed Madinah mushaf, word by word.

The reference is the QCF V2 set that quran.com uses: one font per page and one glyph per word (King Fahd
Complex).  It is only measured: it is downloaded into fonts/ref/ (not committed) and nothing of it is copied
into me_quran.

usage:
    print_compare.py fetch                       download the 604 page fonts (about 200 MB, needs git)
    print_compare.py measure FONT.ttf OUT.pkl [N]   N: at most N occurrences of each word (default: all)
    print_compare.py report  OUT.pkl [WORST.json]   summary, and the words that differ most

How it works
  1. align    the glyphs of all pages, in order, against data/source/quran-uthmani.txt.  Stop signs (zero
              advance) and ayah marks (constant size) are recognised by shape.  An ayah that does not line up
              exactly is left out.
  2. split    both renderings of a word into letter bodies, dots and marks (outline.py)
  3. match    the parts one to one.  Words whose parts do not count up the same are left out.
  4. measure  for every mark its height over the baseline, for unjoined letters the gap between them

All results are in me_quran units; the printed fonts are SCALE times larger.
"""
import sys, os, re, math, json, pickle, collections, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from paths import *
from outline import components

REPO = "https://github.com/quran/quran.com-frontend-next.git"
SUB = "public/fonts/quran/hafs/v2/ttf"
REF = os.path.join(FONTS, "ref")
PAGE = os.path.join(REF, SUB, "p%d.ttf")
FIRST = 0xFC41            # code of the first word of a page
SCALE = 1.30              # printed units per me_quran unit
STOPS = "ۖۗۘۙۚۛۜ"
LETTER = re.compile("[\u0621-\u064a\u0671]")
MAX_COST = 7              # a worse match than this is not trusted


# ---------------------------------------------------------------- 1. align
def fetch():
    if not os.path.isdir(os.path.join(REF, ".git")):
        subprocess.check_call(["git", "clone", "--depth", "1", "--filter=blob:none", "--sparse", REPO, REF])
    subprocess.check_call(["git", "-C", REF, "sparse-checkout", "set", "--no-cone", f"/{SUB}/"])


def tokens():
    """(sura, aya, index, text) for every token as printed; index -1 is the ayah mark."""
    out = []
    for line in open(CORPUS, encoding="utf8"):
        p = line.rstrip("\n").split("|")
        if len(p) != 3:
            continue
        s, a, t = int(p[0]), int(p[1]), p[2].split()
        if a == 1 and s not in (1, 9):
            t = t[4:]                                   # the basmala is not part of the page fonts
        out += [(s, a, i, w) for i, w in enumerate(t)] + [(s, a, -1, "")]
    return out


def page_glyphs():
    """(page, code, kind, width) in reading order; kind: s stop sign, e ayah mark, w word."""
    from fontTools.ttLib import TTFont
    from fontTools.pens.boundsPen import BoundsPen
    out = []
    for pg in range(1, 605):
        f = TTFont(PAGE % pg)
        cm, gs, code = f.getBestCmap(), f.getGlyphSet(), FIRST
        while code in cm:
            pen = BoundsPen(gs)
            gs[cm[code]].draw(pen)
            x0, y0, x1, y1 = pen.bounds
            kind = "s" if f["hmtx"][cm[code]][0] == 0 else \
                   "e" if abs(x1 - x0 - 1997) < 60 and abs(y1 - y0 - 2479) < 60 else "w"
            out.append((pg, code, kind, x1 - x0))
            code += 1
    return out


def align():
    """[((sura, aya, index, word), page, code)] (cached in fonts/ref/words.pkl)"""
    cache = os.path.join(REF, "words.pkl")
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    me, T, G = MeQuran(ORIG), tokens(), page_glyphs()
    width = {}
    def want(t):
        if t[2] < 0:
            return "e"
        if not LETTER.search(t[3]):
            return "s" if t[3] in STOPS else "x"        # x: the sajda sign
        if t[3] not in width:
            width[t[3]] = max(200, me.parts(t[3])[2]) * SCALE
        return width[t[3]]
    W = [want(t) for t in T]

    def cost(a, g):
        if a == "s" or g[2] == "s":
            return 0 if a == g[2] else 4
        if a == "x":
            return 1.5
        if a == "e":
            return 0 if g[2] == "e" else 4
        return min(3, abs(math.log(g[3] / a))) + (g[2] == "e")
    SKIP, BAND, n, m = 2, 80, len(T), len(G)
    prev, back = {j: j * SKIP for j in range(BAND)}, []
    for i in range(n):
        c = min(prev, key=prev.get)
        cur, bk = {}, {}
        for j in range(max(0, c - BAND), min(m, c + BAND) + 1):
            best = [(prev.get(j, 1e9) + SKIP, 1)]
            if j:
                best += [(prev.get(j - 1, 1e9) + cost(W[i], G[j - 1]), 0), (cur.get(j - 1, 1e9) + SKIP, 2)]
            cur[j], bk[j] = min(best)
        back.append(bk)
        prev = cur
    i, j, A = n, m, {}
    while i > 0:
        k = back[i - 1].get(j, 1)
        if k == 0:
            A[i - 1] = j - 1
        i, j = i - (k != 2), j - (k != 1)
    out, cur, bad = [], [], []
    for i, t in enumerate(T):
        cur.append(i)
        if t[2] >= 0:
            continue
        ws = [k for k in cur if not isinstance(W[k], str)]
        js = [A.get(k) for k in cur if A.get(k) is not None]
        ok = i in A and G[A[i]][2] == "e" and all(k in A and G[A[k]][2] != "s" for k in ws) \
            and not any(G[x][2] != "s" for x in range(min(js), max(js)) if x not in set(js))
        if ok:
            out += [(T[k], G[A[k]][0], G[A[k]][1]) for k in ws]
        else:
            bad.append(t[:2])
        cur = []
    print(f"aligned {len(out)} words; ayat left out: {bad}")
    pickle.dump(out, open(cache, "wb"))
    return out


# ---------------------------------------------------------------- 2. split
def _size(b, s=1):
    return (b[2] - b[0]) / s, (b[3] - b[1]) / s


def _is_dot(c, s=1):
    w, h = _size(c["box"], s)
    return not c["holes"] and 90 < w < 330 and 90 < h < 330 and c["area"] / s / s > .42 * w * h \
        and abs(math.log(w / h)) < .4


def _join(L):
    """dots of one letter, as one part"""
    b = [c["box"] for c in L]
    return dict(L[0], area=sum(c["area"] for c in L),
                box=(min(x[0] for x in b), min(x[1] for x in b), max(x[2] for x in b), max(x[3] for x in b)))


class MeQuran:
    def __init__(self, path):
        import uharfbuzz as hb, io
        from fontTools.ttLib import TTFont
        if isinstance(path, TTFont):
            buf = io.BytesIO(); path.save(buf); data = buf.getvalue()
        else:
            data = open(path, "rb").read()
        self.hb, self.tt = hb, TTFont(io.BytesIO(data))
        self.gs, self.order = self.tt.getGlyphSet(), self.tt.getGlyphOrder()
        self.font, self.cache = hb.Font(hb.Face(data)), {}
        self.marks = {g for g, c in self.tt["GDEF"].table.GlyphClassDef.classDefs.items() if c == 3}

    def comps(self, g):
        if g not in self.cache:
            self.cache[g] = sorted(components(self.gs, g), key=lambda c: -c["area"])
        return self.cache[g]

    def shape(self, w):
        """[(glyph, x, y, advance, cluster)] in logical order, and the width"""
        b = self.hb.Buffer(); b.add_str(w); b.direction, b.script, b.language = "rtl", "Arab", "ar"
        self.hb.shape(self.font, b, {})
        x, out = 0, []
        for i, p in zip(b.glyph_infos, b.glyph_positions):
            out.append((self.order[i.codepoint], x + p.x_offset, p.y_offset, p.x_advance, i.cluster))
            x += p.x_advance
        return out[::-1], x

    def parts(self, w):
        """(bodies right to left, dots and marks, width).  A body is a run of joined letters."""
        from shapely.geometry import Polygon
        gl, width = self.shape(w)
        bodies, small, dots = [], [], collections.defaultdict(list)
        for i, (g, ox, oy, _, _) in enumerate(gl):
            for j, c in enumerate(self.comps(g)):
                b = c["box"]
                it = dict(g=g, i=i, poly=c["poly"] + (ox, oy), area=c["area"], holes=c["holes"],
                          box=(b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy))
                if g in self.marks:
                    small.append(dict(it, kind="mark"))
                elif j:
                    (dots[i] if _is_dot(c) else small).append(dict(it, kind="dot"))
                else:
                    P = Polygon(it["poly"]).buffer(0)
                    if bodies and bodies[-1]["geo"].distance(P) < 12:
                        a = bodies[-1]
                        a["geo"] = a["geo"].union(P); a["letters"].append((i, g)); a["area"] += it["area"]
                    else:
                        bodies.append(dict(kind="body", geo=P, letters=[(i, g)], area=it["area"], g=g, i=i))
        for a in bodies:
            a["box"] = a["geo"].bounds
        return bodies, small + [_join(v) for v in dots.values()], width


class Printed:
    page = None

    def comps(self, pg, code):
        from fontTools.ttLib import TTFont
        if self.page != pg:
            f = TTFont(PAGE % pg)
            self.cm, self.gs, self.page = f.getBestCmap(), f.getGlyphSet(), pg
        return components(self.gs, self.cm[code])


def group_dots(cs, gap):
    """Print traces the dots of a letter now as one outline, now as several: join those within gap."""
    rest, groups = [c for c in cs if not _is_dot(c, SCALE)], []
    def dist(a, b):
        a, b = a["box"], b["box"]
        return math.hypot(max(0, a[0] - b[2], b[0] - a[2]), max(0, a[1] - b[3], b[1] - a[3]))
    for c in cs:
        if _is_dot(c, SCALE):
            near = [g for g in groups if any(dist(c, o) < gap for o in g)]
            groups = [g for g in groups if not any(g is h for h in near)] + [[c] + [o for g in near for o in g]]
    return rest + [_join(g) if len(g) > 1 else g[0] for g in groups]


# ---------------------------------------------------------------- 3. match, 4. measure
def match(me, pr):
    """{index in me: index in pr}, vertical offset of the printed word, worst cost.  Glyphs of the printed fonts
    sit up to 150 units off a common baseline, so the offset is taken from the bodies."""
    from scipy.optimize import linear_sum_assignment
    def span(L):
        x0 = min(c["box"][0] for c in L)
        return x0, max(c["box"][2] for c in L) - x0
    (mx, mw), (px, pw), dy = span(me), span(pr), 0
    for _ in range(2):
        C = np.zeros((len(me), len(pr)))
        for i, a in enumerate(me):
            (x0, y0, x1, y1), (w, h) = a["box"], _size(a["box"])
            for j, p in enumerate(pr):
                q, (qw, qh) = p["box"], _size(p["box"], SCALE)
                C[i, j] = abs(((x0 + x1) / 2 - mx) / mw - ((q[0] + q[2]) / 2 - px) / pw) * mw / 300 \
                    + abs((y0 + y1) / 2 - ((q[1] + q[3]) / 2 / SCALE - dy)) / 250 \
                    + (.8 if a["kind"] == "body" else 2.4) * (abs(math.log(w / qw)) + abs(math.log(h / qh))) \
                    + abs(math.log(a["area"] / (p["area"] / SCALE ** 2)))
        r, c = linear_sum_assignment(C)
        d = [((pr[j]["box"][1] + pr[j]["box"][3]) / SCALE - me[i]["box"][1] - me[i]["box"][3]) / 2
             for i, j in zip(r, c) if me[i]["kind"] == "body"]
        dy = float(np.median(d))
    return dict(zip(r, c)), dy, max(C[i, j] for i, j in zip(r, c))


def compare(me_parts, pr_comps):
    """None, or {"parts": [(kind, glyph, index, box, printed box)], "gaps": [(me, print)], "cost"}"""
    from shapely.geometry import Polygon
    bodies, small, _ = me_parts
    me = bodies + small
    for gap in (None, 100, 45):
        q = pr_comps if gap is None else group_dots(pr_comps, gap)
        if len(q) == len(me):
            break
    else:
        return None
    m, dy, cost = match(me, q)
    if cost > MAX_COST:
        return None
    out = []
    for i, a in enumerate(me):
        b = q[m[i]]["box"]
        out.append((a["kind"], a["g"], a.get("letters", a["i"]), a["box"],
                    (b[0] / SCALE, b[1] / SCALE - dy, b[2] / SCALE, b[3] / SCALE - dy)))
    geo = [Polygon(q[m[i]]["poly"] / SCALE).buffer(0) for i in range(len(bodies))]
    gaps = [(bodies[i]["geo"].distance(bodies[i + 1]["geo"]), geo[i].distance(geo[i + 1])) for i in range(len(geo) - 1)]
    return {"parts": out, "gaps": gaps, "cost": cost}


def _measure_pages(a):
    font, items = a
    me, pr, memo, out = MeQuran(font), Printed(), {}, []
    for t, pg, code in items:
        if t[3] not in memo:
            memo[t[3]] = me.parts(t[3])
        out.append((t, pg, code, compare(memo[t[3]], pr.comps(pg, code))))
    return out


def measure(font, per_word=None):
    from multiprocessing import Pool
    count, todo = collections.Counter(), []
    for x in align():
        count[x[0][3]] += 1
        if x[1] > 2 and (not per_word or count[x[0][3]] <= per_word):    # pages 1 and 2 are set larger
            todo.append(x)
    pages = collections.defaultdict(list)
    for x in todo:
        pages[x[1] // 6].append(x)
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    with Pool() as p:
        return [r for part in p.imap(_measure_pages, [(font, v) for v in pages.values()]) for r in part]


# ---------------------------------------------------------------- report
def score(r):
    """How far a word is from print: (mean gap error, mean mark height error) in units"""
    g = [abs(a - b) for a, b in r["gaps"]]
    y = [abs(p[3][1] + p[3][3] - p[4][1] - p[4][3]) / 2 for p in r["parts"] if p[0] == "mark"]
    return (float(np.mean(g)) if g else 0.), (float(np.mean(y)) if y else 0.)


def report(R, worst=None):
    ok = [r for r in R if r[3]]
    print(f"words measured {len(ok)} of {len(R)}")
    def line(name, v):
        v = np.array(v)
        print(f"{name:34} n {len(v):6}  me {np.median(v[:, 0]):6.0f}  print {np.median(v[:, 1]):6.0f}  "
              f"median error {np.median(abs(v[:, 0] - v[:, 1])):5.0f}")
    gaps, marks, width = collections.defaultdict(list), collections.defaultdict(list), []
    for _, _, _, r in ok:
        B = [p for p in r["parts"] if p[0] == "body"]
        a, b = [[f(p[k][j] for p in B) for f, j in ((max, 2), (min, 0))] for k in (3, 4)]
        width.append((a[0] - a[1], b[0] - b[1]))
        for k, g in enumerate(r["gaps"]):
            gaps[B[k][2][-1][1]].append(g)
        for p in r["parts"]:
            if p[0] == "mark":
                marks[p[1]].append(((p[3][1] + p[3][3]) / 2, (p[4][1] + p[4][3]) / 2))
    line("word width", width)
    print("\ngap after the letter"); line("(all)", [g for v in gaps.values() for g in v])
    for k, v in sorted(gaps.items(), key=lambda x: -len(x[1]))[:16]:
        line("  " + k, v)
    print("\nheight of the mark"); line("(all)", [g for v in marks.values() for g in v])
    for k, v in sorted(marks.items(), key=lambda x: -len(x[1]))[:16]:
        line("  " + k, v)
    by = collections.defaultdict(list)
    for t, pg, code, r in ok:
        by[t[3]].append((score(r), t[:3], pg, code))
    rows = [dict(word=w, gap=float(np.median([x[0][0] for x in v])), height=float(np.median([x[0][1] for x in v])),
                 n=len(v), at="%d:%d:%d" % (v[0][1][0], v[0][1][1], v[0][1][2] + 1), page=v[0][2], code=v[0][3])
            for w, v in by.items()]
    rows.sort(key=lambda r: -(r["gap"] + r["height"]))
    s = np.array([r["gap"] + r["height"] for r in rows])
    print(f"\ndistinct words {len(rows)}; gap error + height error: median {np.median(s):.0f}, "
          f"90th percentile {np.percentile(s, 90):.0f}; over 400: {(s > 400).sum()}")
    if worst:
        json.dump(rows, open(worst, "w"), ensure_ascii=False, indent=0)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "fetch":
        fetch(); align()
    elif cmd == "measure":
        pickle.dump(measure(sys.argv[2], int(sys.argv[4]) if len(sys.argv) > 4 else None), open(sys.argv[3], "wb"))
    elif cmd == "report":
        report(pickle.load(open(sys.argv[2], "rb")), sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        sys.exit(__doc__)
