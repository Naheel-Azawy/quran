"""Write kern.json: bring isolated ain closer to the letter on its right.
The reduction per neighbour glyph is calibrated on the measured ink distance: the median over the text must
reach TARGET units, and no instance may bring a letter closer than MIN_INK to the other letter or its marks (mark against
mark is left to solve2.py).  usage: kern.py [TARGET]"""
import sys, json, collections, statistics
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *
import solve
from patch import build
TARGET = int(sys.argv[1]) if len(sys.argv) > 1 else 300
MIN_INK = 100
words = corpus_words(CORPUS)
orig = Shaper(ORIG)
cand = collections.defaultdict(int)
for w in words:
    g, _ = orig.shape(w)
    L = [i for i, x in enumerate(g) if x[0] not in orig.marks]
    for a, b in zip(L, L[1:]):
        if g[a][0] == "ain":
            cand[g[b][0]] += 1
pairs = [[f, "ain", 0] for f in sorted(cand)]


def measure(pairs):
    sh = Shaper(build({"marks": [], "kern": {"pairs": [p for p in pairs if p[2]]}}))
    dist, ink = collections.defaultdict(list), collections.defaultdict(list)
    for w in words:
        g, _ = sh.shape(w)
        if not any(x[0] == "ain" for x in g):
            continue
        pl = [sh.placed(x) for x in g]
        cls = solve.clusters(sh, g)                       # logical order: right letter first
        for c1, c2 in zip(cls, cls[1:]):
            if g[c2[0]][0] != "ain":
                continue
            first = g[c1[0]][0]
            d = ink_distance(pl[c1[0]], pl[c2[0]])
            if d:
                dist[first].append(d)
            m = [ink_distance(pl[i], pl[j]) for i in c1 for j in c2
                 if pl[i] is not None and pl[j] is not None and (i == c1[0] or j == c2[0])]   # marks vs marks: solve2
            ink[first].append(min(x for x in m if x is not None))
    return dist, ink


frozen = set()
for it in range(16):
    dist, ink = measure(pairs)
    moved = False
    for p in pairs:
        f = p[0]
        if f in frozen or not dist.get(f):
            continue
        err = statistics.median(dist[f]) - TARGET
        if err <= 24:
            frozen.add(f); continue
        old = p[2]
        p[2] -= int(round(err / 8) * 8)
        d2, i2 = measure([q if q is not p else p for q in pairs])
        if min(i2[f]) < MIN_INK:                      # would bring ink too close: keep the previous value
            p[2] = old; frozen.add(f)
        else:
            moved = True
    if not moved:
        break
dist, ink = measure(pairs)
for p in pairs:
    f = p[0]
    print(f"{f:12} kern {p[2]:6}  median gap {statistics.median(dist[f]):6.0f}  closest ink {min(ink[f]):6.0f}  n={len(dist[f])}")
json.dump({"pairs": [p for p in pairs if p[2]]}, open(KERN_JSON, "w"))
