"""Audit mark collisions, floating marks and letter-pair gaps of a font over the Quran text.
usage: audit.py FONT [OUT.json]"""
import sys, json, collections, statistics
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *

font = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else None
sh = Shaper(font)
words = corpus_words(CORPUS)
OVL_MIN = 12        # px (8x8 font units each) of shared ink between two marks
issues = collections.defaultdict(list)   # kind -> [(word, loc, detail)]
gaps = collections.defaultdict(list)     # (right glyph, left glyph) -> [(dist, word)]
mark_gap = collections.defaultdict(list) # mark glyph -> [(gap, word)]

for w, loc in words.items():
    g, adv = sh.shape(w)
    pl = [sh.placed(x) for x in g]
    ism = [x[0] in sh.marks for x in g]
    for i in range(len(g)):
        for j in range(i + 1, len(g)):
            if ism[i] and ism[j]:
                o = overlap(pl[i], pl[j])
                if o >= OVL_MIN:
                    issues["mark-mark"].append((w, loc, f"{g[i][0]}+{g[j][0]} {o}"))
    # floating: gap between a mark's bottom and the ink below it (above-letter marks only)
    for i in range(len(g)):
        if not ism[i] or pl[i] is None:
            continue
        x0, y0, x1, y1 = bbox(pl[i])
        if y0 < 0 and y1 < 200:   # below-baseline marks are measured downwards instead
            continue
        top = None
        for j in range(len(g)):
            if j == i or pl[j] is None:
                continue
            A, ax, ay = pl[j]
            if g[j][0] in sh.marks and bbox(pl[j])[1] >= y0:    # only ink beneath
                continue
            lo, hi = max(ax, x0), min(ax + A.shape[1], x1 + 1)
            if lo >= hi:
                continue
            col = A[:, lo - ax:hi - ax]
            ys = np.nonzero(col.any(axis=1))[0]
            ys = ys[(ys + ay) < y0 + 2]
            if len(ys):
                t = ys.max() + ay
                top = t if top is None else max(top, t)
        if top is not None:
            mark_gap[g[i][0]].append(((y0 - top) * SCALE, w))
    for i in range(len(g) - 1):
        if not ism[i] and not ism[i + 1]:
            pass
    letters = [k for k in range(len(g)) if not ism[k]]
    for a, b in zip(letters, letters[1:]):
        d = ink_distance(pl[a], pl[b])
        if d is not None and d > 0:
            gaps[(g[a][0], g[b][0])].append((d, w))

res = {"words": len(words), "mark-mark": issues["mark-mark"]}
# floating outliers per mark glyph: far above that glyph's median gap
fl = []
for m, lst in mark_gap.items():
    if len(lst) < 5:
        continue
    med = statistics.median(v for v, _ in lst)
    for v, w in lst:
        if v - med > 300:
            fl.append((w, words[w], f"{m} gap {v:.0f} median {med:.0f}"))
res["float"] = fl
# pair gaps: per pair class, compare to median gap of all non-joined pairs
allv = [d for l in gaps.values() for d, _ in l]
res["gap_median"] = statistics.median(allv) if allv else None
res["gaps"] = {f"{a}|{b}": (len(l), statistics.median(d for d, _ in l)) for (a, b), l in gaps.items() if len(l) >= 3}
res["mark_gap_stats"] = {m: (len(l), statistics.median(v for v, _ in l), min(v for v, _ in l), max(v for v, _ in l)) for m, l in mark_gap.items() if len(l) >= 5}
print("words", len(words), "mark-mark", len(issues["mark-mark"]), "float", len(fl), "gapmedian", res["gap_median"])
if out:
    json.dump(res, open(out, "w"), ensure_ascii=False, default=float)
