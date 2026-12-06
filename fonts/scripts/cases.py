"""cases.py : classify the words of the text by problem case, report before/after counts,
write /tmp/cases.json with example words per case."""
import sys, json, random, collections
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = sys.argv[:1]
import solve2
from fontlib import *
solve = solve2.solve
o, p = Shaper(ORIG), Shaper(PATCHED)
kern_first = {a for a, b, v in json.load(open(KERN_JSON))["pairs"]}


def facts(sh, w):
    g, _ = sh.shape(w)
    pl = [sh.placed(x) for x in g]
    cls = solve.clusters(sh, g)
    f = collections.defaultdict(int)
    for c in cls:
        m = [i for i in c[1:] if pl[i] is not None]
        for a in range(len(m)):
            for b in range(a + 1, len(m)):
                ga, gb = g[m[a]][0], g[m[b]][0]
                if overlap(pl[m[a]], pl[m[b]]) >= solve.IN_CLUSTER_MIN:
                    names = {ga, gb}
                    if "uni0670" in names: f["A"] += 1
                    if any(solve.is_stop(n) for n in names): f["B"] += 1
        names = [g[i][0] for i in c[1:]]
        for k in range(len(names) - 1):       # logical order: sign then a regular mark = displaced
            if solve.is_stop(names[k]) and not solve.is_stop(names[k + 1]) and g[c[1 + k + 1]][3] > 2900:
                f["C"] += 1
    cm = [[i for i in c[1:] if pl[i] is not None] for c in cls]
    for c in range(len(cm) - 1):
        for i in cm[c]:
            for j in cm[c + 1]:
                if solve2.close(pl[i], pl[j]):
                    pair = tuple(sorted((g[i][0], g[j][0])))
                    if pair == ("fathah", "fathah"): f["E"] += 1
                    elif pair == ("kasrah", "kasrah"): f["F"] += 1
                    elif any(n.startswith("uni06E") or n == "uni0653" for n in pair): f["H"] += 1
                    else: f["G"] += 1
    for k in range(len(g)):
        if g[k][0] == "ain":
            L = [i for i in range(len(g)) if g[i][0] not in sh.marks]
            pos = L.index(k) if k in L else None
            if pos is not None and pos + 1 < len(L) and g[L[pos + 1]][0] in kern_first:
                d = ink_distance(pl[k], pl[L[pos + 1]])
                if d and d > 400: f["D"] += 1       # gap wider than the typical letter pair (median 308)
    return f


names = {"A": "dagger alef over shaddah / fatha", "B": "stop sign over another mark",
         "C": "sukun or mark displaced by a stop sign", "D": "wide gap before isolated ain",
         "E": "fatha next to fatha (neighbouring letters)", "F": "kasra next to kasra",
         "G": "other neighbouring marks (damma, sukun, shaddah, ...)", "H": "small madda / hamza marks on tatweel"}
before, after = collections.defaultdict(list), collections.defaultdict(int)
for w in solve.words:
    fa, fb = facts(o, w), facts(p, w)
    for k in names:
        if fa[k]: before[k].append(w)
        if fb[k]: after[k] += 1
random.seed(5)
out = {}
print(f"{'case':58}{'words before':>14}{'words after':>13}")
for k, n in names.items():
    ws = before[k]
    print(f"{k + '  ' + n:58}{len(ws):>14}{after[k]:>13}")
    good = [w for w in ws if 4 <= len(w) <= 10]
    random.shuffle(good)
    pick, seen = [], set()
    for w in good:
        key = w[:2]
        if key not in seen:
            pick.append(w); seen.add(key)
        if len(pick) == 5: break
    out[k] = {"title": n, "words": pick}
json.dump(out, open("/tmp/cases.json", "w"), ensure_ascii=False)
