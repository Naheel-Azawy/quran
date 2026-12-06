"""Compare original and patched font over the whole text.
- every word whose shaping differs must be explained by a mark rule or the ain kern
- remaining collisions: in-cluster (must be 0) and between neighbouring clusters (reported)"""
import sys, json, collections
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *
import solve
a, b = Shaper(ORIG), Shaper(PATCHED)
rules = json.load(open(RULES))["marks"]
ctxs = {tuple(r["ctx"]) for r in rules}
changed = unexplained = 0
cross = collections.Counter(); cross_ex = {}
incl = []
for w in solve.words:
    ga, _ = a.shape(w); gb, _ = b.shape(w)
    if ga != gb:
        changed += 1
        cl_a = solve.clusters(a, ga)
        seq = [tuple(ga[i][0] for i in cl) for cl in cl_a]
        explained = any(s in ctxs for s in seq) or any(s + t in ctxs for s, t in zip(seq, seq[1:])) or any(x[0] == "ain" for x in ga)
        if not explained:
            unexplained += 1; print("UNEXPLAINED", w)
    pl = [b.placed(x) for x in gb]
    mk = [i for i, x in enumerate(gb) if x[0] in b.marks]
    cls = {}
    for c, cl in enumerate(solve.clusters(b, gb)):
        for i in cl: cls[i] = c
    for x in range(len(mk)):
        for y in range(x + 1, len(mk)):
            i, j = mk[x], mk[y]
            o = overlap(pl[i], pl[j])
            if o >= solve.IN_CLUSTER_MIN:
                if cls[i] == cls[j]:
                    incl.append((w, gb[i][0], gb[j][0], o))
                else:
                    k = "+".join(sorted((gb[i][0], gb[j][0]))); cross[k] += 1; cross_ex.setdefault(k, (w, o))
print("words", len(solve.words), "changed", changed, "unexplained", unexplained)
print("in-cluster collisions left", len(incl), incl[:10])
print("cross-cluster mark collisions (>=%d px):" % solve.IN_CLUSTER_MIN, sum(cross.values()))
for k, v in cross.most_common(12): print("  ", k, v, cross_ex[k])
