"""Fit me_quran to the printed mushaf: writes rules/print.json from a measurement of print_compare.py.

usage: print_fit.py BARE.pkl        (BARE: the font without any rule, see README)

  marks    height of the marks: a shift per letter form (above, below) plus a shift per mark, fitted as medians.
           For letters that stand alone the sideways position is fitted too; inside joined letters it cannot be
           measured, because print stretches the connections.
  kern     gap between unjoined letters: the median gap in print less WEIGHT (me_quran has thicker strokes, so
           the same spacing leaves less white), as close as the marks around it allow.
Letter shapes, stroke weight, stacked ligatures and stretched kafs of the print are not touched.
"""
import sys, os, json, pickle, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from shapely.geometry import Polygon
from shapely.affinity import translate
from paths import *
from fontlib import corpus_words
from print_compare import MeQuran
from clearance import Parts, stretched, DOT, LETTER, ON_LETTER
import patch

WEIGHT = 65          # stem of the alef: about 135 units here, 70 in print
MIN_GAP = 110        # between letter bodies, whatever print does
MARK_BODY = 90       # between a mark and a letter
MARK_MARK = 100      # between marks; solve2.py widens this to its own MIN_GAP
MARK_CAP = lambda v: float(np.clip(v, -200, 200))
ALEF_OWN, ALEF_NEXT = 110, 150   # a dagger alef between two letters: from its own letter, from the next one
MIN_N = 8            # fewer samples than this do not make a rule
ABOVE, BELOW = 0, 1  # mark classes of the font


def anchors(f):
    """{letter: {class: [(x, y) per component]}}, {mark: (class, x, y)}"""
    L = f["GPOS"].table.LookupList.Lookup
    base, mark = collections.defaultdict(dict), {}
    for i in (0, 1):
        for st in L[i].SubTable:
            for g, r in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord):
                mark[g] = (r.Class, r.MarkAnchor.XCoordinate, r.MarkAnchor.YCoordinate)
            if i == 0:
                rows = [(g, [r.BaseAnchor]) for g, r in zip(st.BaseCoverage.glyphs, st.BaseArray.BaseRecord)]
            else:
                rows = [(g, [c.LigatureAnchor for c in a.ComponentRecord])
                        for g, a in zip(st.LigatureCoverage.glyphs, st.LigatureArray.LigatureAttach)]
            for g, comps in rows:
                for k in (0, 1):
                    base[g][k] = [(c[k].XCoordinate, c[k].YCoordinate) if c[k] else None for c in comps]
    return base, mark


def fit_marks(R, me):
    base, mark = anchors(me.tt)
    obs, stacked, memo = [], collections.defaultdict(list), {}
    for (_, _, _, w), _, _, r in R:
        if not r:
            continue
        if w not in memo:
            memo[w] = me.shape(w)[0]
        gl = memo[w]
        body = {i: p for p in r["parts"] if p[0] == "body" for i, _ in p[2]}
        d = {p[2]: ((p[4][0] + p[4][2] - p[3][0] - p[3][2]) / 2, (p[4][1] + p[4][3] - p[3][1] - p[3][3]) / 2)
             for p in r["parts"] if p[0] == "mark"}
        for i, (dx, dy) in d.items():
            g = gl[i][0]
            if g not in mark:
                continue
            b = i - 1
            while b >= 0 and gl[b][0] in me.marks:
                b -= 1
            if b < 0 or gl[b][0] not in base:
                continue
            k = mark[g][0]
            before = [j for j in range(b + 1, i) if mark.get(gl[j][0], (None,))[0] == k]
            if before:
                if gl[before[-1]][0] == "shaddah" and before[-1] in d:
                    stacked[g].append(dy - d[before[-1]][1])
                continue
            anc = base[gl[b][0]][k]
            cand = [(abs(gl[b][1] + a[0] - mark[g][1] - gl[i][1]), c) for c, a in enumerate(anc) if a]
            if not cand:
                continue
            bd = body.get(b)
            alone = bd and len(bd[2]) == 1 and len(anc) == 1
            shift = dx - (bd[4][0] + bd[4][2] - bd[3][0] - bd[3][2]) / 2 if alone else None
            obs.append(((gl[b][0], min(cand)[1], k), g, shift, dy))
    L, K = collections.defaultdict(float), collections.defaultdict(float)
    byL, byK = collections.defaultdict(list), collections.defaultdict(list)
    for o in obs:
        byL[o[0]].append(o); byK[o[1]].append(o)
    for _ in range(12):
        for l, v in byL.items():
            if len(v) >= MIN_N:
                L[l] = float(np.median([o[3] - K[o[1]] for o in v]))
        for m, v in byK.items():
            if len(v) >= MIN_N:
                K[m] = MARK_CAP(np.median([o[3] - L[o[0]] for o in v]))
    letters = {}
    for l, v in byL.items():
        x = [o[2] for o in v if o[2] is not None]
        dx = float(np.clip(np.median(x), -120, 120)) if len(x) >= 20 else 0
        letters[l] = [dx, L[l], collections.Counter(o[1] for o in v)]
    # letters that were not measured get the usual shift of their class
    usual = {k: float(np.median([L[o[0]] for o in obs if o[0][2] == k])) for k in (0, 1)}
    for g, a in base.items():
        for k in (0, 1):
            for c, xy in enumerate(a[k]):
                if xy and len(byL.get((g, c, k), [])) < MIN_N:
                    letters[g, c, k] = [0, usual[k], letters.get((g, c, k), [0, 0, collections.Counter()])[2]]
    stack = {m: float(np.median(v)) for m, v in stacked.items() if len(v) >= MIN_N}

    keep_clear(me, base, mark, letters, K, stack)
    r10 = lambda x: int(round(x / 8) * 8)
    out = {"letters": [[g, c, k, r10(v[0]), r10(v[1])] for (g, c, k), v in sorted(letters.items()) if r10(v[0]) or r10(v[1])],
           "marks": {m: r10(v) for m, v in sorted(K.items()) if r10(v)},
           "stacked": {m: r10(v) for m, v in sorted(stack.items()) if r10(v)}}
    print(f"marks: {len(obs)} samples, {len(out['letters'])} anchors, {len(out['marks'])} marks, {len(stack)} stacked")
    return out


def keep_clear(me, base, mark, letters, K, stack):
    """Medians bring some marks too close.  Hold every mark to the clearances of print (clearance.py) from the
    dots and the ink of its own letter, also when the letter is stretched: tatweel slides the marks sideways,
    a kasra for example under the dot of a beh.  Moves letters and stack in place."""
    tat = me.tt.getBestCmap()[0x640]
    adv = me.tt["hmtx"][tat][0]
    P = Parts(me)
    uses, piled = collections.defaultdict(collections.Counter), {}
    for w in {v for w in corpus_words(CORPUS) for v in [w, *stretched(w)]}:
        gl = me.shape(w)[0]
        for i, (g, x, y, _, _) in enumerate(gl):
            if g not in mark:
                continue
            b = i - 1
            while b >= 0 and gl[b][0] in me.marks:
                b -= 1
            if b < 0 or gl[b][0] not in base:
                continue
            k = mark[g][0]
            before = [j for j in range(b + 1, i) if mark.get(gl[j][0], (None,))[0] == k]
            if before:
                if gl[before[-1]][0] == "shaddah":
                    piled.setdefault(g, (x - gl[before[-1]][1], y - gl[before[-1]][2]))
                continue
            cand = [(abs(gl[b][1] + a[0] - mark[g][1] - x), c) for c, a in enumerate(base[gl[b][0]][k]) if a]
            if not cand:
                continue
            e = i + 1
            while e < len(gl) and gl[e][0] in me.marks:
                e += 1
            n = 0
            while e + n < len(gl) and gl[e + n][0] == tat:
                n += 1
            uses[gl[b][0], min(cand)[1], k][g, n] += 1
    held = 0
    for l, use in uses.items():
        g, c, k = l
        v = letters.setdefault(l, [0, 0, collections.Counter()])
        ax, ay = base[g][k][c]
        total = sum(use.values())
        own = {n: P.shapes(g) + [(q, translate(p, -adv * (j + 1))) for j in range(n) for q, p in P.shapes(tat)]
               for n in {n for _, n in use}}
        memo, shapes = {}, {m: P.shapes(m) for m, _ in use}
        def short(m, n, dx, dy):                             # how far below the limits, in units
            key = m, n, dx, dy
            if key not in memo:
                sx, sy = ax - mark[m][1] + dx - n * adv / 2, ay - mark[m][2] + dy + K[m]
                memo[key] = max([0] + [(DOT if kind == "dot" else LETTER) - p.distance(q)
                                       for p in (translate(p, sx, sy) for _, p in shapes[m]) for kind, q in own[n]])
            return memo[key]
        def cost(d):
            crowd = sum(q * short(m, n, *d) for (m, n), q in use.items() if m not in ON_LETTER)
            # sideways costs more: a mark must stay with its letter (above the stem of a tah, not beside it)
            return 5 * crowd / total + .3 * abs(d[0] - v[0]) + .1 * abs(d[1] - v[1])
        away = 1 if k == ABOVE else -1
        best = None
        for d in {(v[0], v[1]), (0, 0), (v[0], v[1] + 160 * away), (v[0], v[1] + 400 * away),
                  (v[0] - 100, v[1]), (v[0] + 100, v[1])}:
            now, step = cost(d), 64
            while step >= 8:                                 # downhill from several starts
                q = min((cost(e), e) for e in [(d[0] + x, d[1] + y) for x in (-step, 0, step) for y in (-step, 0, step)])
                if q[0] < now - 1e-6:
                    now, d = q
                else:
                    step //= 2
            if best is None or now < best[0]:
                best = now, d
        held += best[1] != (v[0], v[1])
        v[0], v[1] = best[1]
    for m, (x, y) in piled.items():
        while P.shapes(m) and min(translate(p, x, y + stack.get(m, 0)).distance(q)
                                  for _, p in P.shapes(m) for _, q in P.shapes("shaddah")) < DOT:
            stack[m] = stack.get(m, 0) + 8
    print(f"clearance: {held} of {len(uses)} anchors moved away from the letter")


def fit_alef(R, me):
    """A dagger alef after a fatha on an unjoined letter: print stands it to the left of the letter, lower than
    the fatha, and leaves room for it.  me: the font with the mark shifts already in it.
    Returns {letter: [dx, dy]}."""
    alef, fatha = "uni0670", "fathah"
    geo = {g: [Polygon(c["poly"]).buffer(0) for c in me.comps(g)] for g in (alef, fatha)}
    obs, now, memo = collections.defaultdict(list), {}, {}
    for w in corpus_words(CORPUS):
        if "\u064E\u0670" not in w:
            continue
        gl = me.shape(w)[0]
        for i in range(2, len(gl)):
            if gl[i][0] == alef and gl[i - 1][0] == fatha and gl[i - 2][0] not in me.marks:
                # inside a ligature the two marks can belong to different letters: only plain letters
                if gl[i][4] == gl[i - 2][4] and w[gl[i][4]:].find("\u064E\u0670") in (1, 2):
                    now.setdefault(gl[i - 2][0], (gl[i][1] - gl[i - 2][1], gl[i][2], gl[i - 1][1] - gl[i - 2][1], gl[i - 1][2]))
    for (_, _, _, w), _, _, r in R:
        if not r or "\u064E\u0670" not in w:
            continue
        if w not in memo:
            memo[w] = me.shape(w)[0]
        gl = memo[w]
        for p in r["parts"]:
            i = p[2]
            if p[0] != "mark" or gl[i][0] != alef or gl[i - 1][0] != fatha or gl[i - 2][0] not in now:
                continue
            b = next(q for q in r["parts"] if q[0] == "body" and any(j == i - 2 for j, _ in q[2]))
            if p[4][3] - p[4][1] > 400:                      # else it was matched to something else
                obs[gl[i - 2][0]].append((p[4][2] - b[4][0], (p[4][1] + p[4][3]) / 2))
    out, ab = {}, me.comps(alef)[0]["box"]
    for g, (ax, ay, fx, fy) in now.items():
        if not obs.get(g):
            print("alef: no sample for", g); continue
        x, y = np.median(obs[g], axis=0)
        body = [Polygon(c["poly"]).buffer(0) for c in me.comps(g)]
        left = min(q.bounds[0] for q in body)
        dx, dy = left + x - ab[2] - ax, y - (ab[1] + ab[3]) / 2 - ay
        def clear(dx, dy):
            a = [translate(p, ax + dx, ay + dy) for p in geo[alef]]
            return min(p.distance(q) for p in a for q in body) >= ALEF_OWN and \
                min(p.distance(translate(q, fx, fy)) for p in a for q in geo[fatha]) >= MARK_MARK
        best = min(((abs(u) + abs(v), dx + u, dy + v) for u in range(-480, 41, 8) for v in range(-160, 161, 16)
                    if clear(dx + u, dy + v)), default=None)
        if best:
            out[g] = [int(round(best[1] / 8) * 8), int(round(best[2] / 8) * 8)]
            print(f"alef after {g}: n {len(obs[g])}, moved {out[g]}, {best[0]:.0f} from print")
    return out


def fit_kern(R, me):
    """me: the font with the mark shifts already in it"""
    pair, right = collections.defaultdict(list), collections.defaultdict(list)
    for *_, r in R:
        if r:
            B = [p for p in r["parts"] if p[0] == "body"]
            for a, b, g in zip(B, B[1:], r["gaps"]):
                k = (a[2][-1][1], b[2][0][1])
                v = (g[1], a[4][0] - b[4][2])
                pair[k].append(v); right[k[0]].append(v)
    def target(k):
        v, r = pair.get(k, []), right.get(k[0], [])
        if len(r) < MIN_N:
            return None
        n, (rg, rx) = len(v), np.median(r, axis=0)
        g, x = np.median(v, axis=0) if n else (rg, rx)
        g, x = (n * g + 3 * rg) / (n + 3), (n * x + 3 * rx) / (n + 3)
        return max(MIN_GAP, g - WEIGHT), x - 80
    best, seen, free = {}, set(), {}
    for w in corpus_words(CORPUS):
        bodies, small, _ = me.parts(w)
        if len(bodies) < 2:
            continue
        last = [b["letters"][-1][0] for b in bodies]
        gl = me.shape(w)[0]
        own = collections.defaultdict(list)                  # body -> its marks and dots
        for s in small:
            n = next((n for n, b in enumerate(bodies) if any(i == s["i"] for i, _ in b["letters"])), None)
            if n is None:                                    # a mark: the body of the letter before it
                n = max([n for n, b in enumerate(bodies) if b["letters"][0][0] < s["i"]], default=0)
            stands = s["g"].startswith("uni0670") and gl[s["i"] - 1][0] in ("fathah", "shaddah")
            own[n].append(("alef" if stands else s["kind"], Polygon(s["poly"]).buffer(0)))
        for n in range(len(bodies) - 1):
            a, b = bodies[n], bodies[n + 1]
            k = (a["g"] if len(a["letters"]) == 1 else a["letters"][-1][1], b["letters"][0][1])
            ctx = tuple(x[0] for x in gl[a["letters"][max(0, len(a["letters"]) - 2)][0]:
                                        (b["letters"][2][0] if len(b["letters"]) > 2 else
                                         bodies[n + 2]["letters"][0][0] if n + 2 < len(bodies) else len(gl))])
            if (k, ctx) in seen or "uni0670" in k[0] + k[1]:      # the drawn alefs of 2:72 are placed by hand
                continue
            seen.add((k, ctx))
            t = target(k)
            if not t:
                continue
            gap, xgap = t
            if k not in free:                                # by the letters alone, no marks
                now, v = a["geo"].distance(b["geo"]), 0
                if now < gap - 40:
                    while v < 80 and translate(a["geo"], v + 8).distance(b["geo"]) < gap:
                        v += 8
                else:
                    x0 = a["box"][0] - b["box"][2]
                    while x0 + v - 8 > xgap and translate(a["geo"], v - 8).distance(b["geo"]) >= gap:
                        v -= 8
                free[k] = v if abs(v) >= 24 else 0
            v = free[k]
            i, j = a["letters"][-1][0], b["letters"][0][0]
            alef = [x[0] for x in gl[i + 1:j]][-2:] == ["fathah", "uni0670"] or \
                "uni0670" in [x[0] for x in gl[i + 1:j]] and "fathah" in [x[0] for x in gl[i + 1:j]]
            if v < 0 or alef:
                RR = [("body", a["geo"])] + own[n]
                LL = [("body", b["geo"])] + own[n + 1]
                far = [("body", bodies[n + 2]["geo"])] if n + 2 < len(bodies) else []
                def limit(p, q):
                    if "alef" in (p, q) and "mark" not in (p, q):
                        return ALEF_NEXT
                    p, q = ("mark" if x == "alef" else x for x in (p, q))
                    if "mark" not in (p, q):
                        return MIN_GAP
                    return MARK_MARK if p == q else DOT if "dot" in (p, q) else MARK_BODY
                room = 0
                while alef and room < 480 and any(translate(p, room).distance(q) < ALEF_NEXT for kp, p in RR
                                                  if kp == "alef" for kq, q in LL if kq in ("body", "dot")):
                    room += 8                                # the alef needs its place, even if that widens the word
                chk = [(p, q, min(limit(kp, kq), p.distance(q))) for kp, p in RR for kq, q in LL + far]
                chk = [c for c in chk if c[0].bounds[0] + v - 120 < c[1].bounds[2]]
                x = 0
                while x > v and all(translate(p, x - 8).distance(q) >= lim - 1 for p, q, lim in chk):
                    x -= 8
                v = max(v, room) if room else x
            # the marks of the two letters that meet
            e = next((x for x in range(j + 1, len(gl)) if gl[x][0] not in me.marks), len(gl))
            best.setdefault(k, []).append((v, tuple(x[0] for x in gl[i + 1:j]), tuple(x[0] for x in gl[j + 1:e]), w))
    freq = collections.Counter(t[3] for t, *_ in R)
    pairs, rules = [], []
    for k, v in best.items():
        by = collections.defaultdict(list)
        for x in v:
            by[x[1], x[2]].append(x[0])
        by = {c: max(q) if min(q) < 0 else min(q) for c, q in by.items()}      # the most cautious value
        r8 = lambda q: int(round(q / 16) * 16)
        count = collections.Counter()
        for x in v:
            count[r8(by[x[1], x[2]])] += freq[x[3]] or 1
        # the default is the value that most text gets; tighter contexts just use it when it is close
        d = count.most_common(1)[0][0]
        if d:
            pairs.append([k[0], k[1], d])
        odd = {c for c, q in by.items() if r8(q) - d >= 32 or r8(q) - d <= -64}
        for c, q in by.items():
            ra, la = c
            if c in odd:
                rules.append([k[0], list(ra), k[1], list(la), r8(q) - d])
            elif any(ra == a and la[:len(b)] == b for a, b in odd):    # would match the start of an exception
                rules.append([k[0], list(ra), k[1], list(la), 0])
    return pairs, rules


if __name__ == "__main__":
    R = pickle.load(open(sys.argv[1], "rb"))
    out = fit_marks(R, MeQuran(patch.build({"marks": []})))
    out["alef"] = fit_alef(R, MeQuran(patch.build({"marks": [], "print": out})))
    out["kern"], out["kern_marks"] = fit_kern(R, MeQuran(patch.build({"marks": [], "print": out})))
    json.dump(out, open(PRINT_JSON, "w"), indent=0)
    print("kerning:", len(out["kern"]), "pairs,", len(out["kern_marks"]), "exceptions by marks")
