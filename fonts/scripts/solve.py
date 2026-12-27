"""Derive mark rules for rules.json by iterating: shape, find overlaps inside one letter cluster,
move the later mark clear of the earlier one, rebuild, repeat.  usage: solve.py [iterations]"""
import sys, json, collections
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *
from patch import build
import os
KERN = {"print": json.load(open(PRINT_JSON))} if os.path.exists(PRINT_JSON) else {}

IN_CLUSTER_MIN = 25      # px of shared ink that counts as a collision
STEP = 3                 # px (24 units) per search step
MARGIN = 1               # extra steps of clearance
HIGH = 2900              # marks whose top passes this (units) are displaced, not stacked
words = corpus_words(CORPUS)
rules = json.load(open(RULES)) if len(sys.argv) > 2 else {"marks": []}
by_ctx = {tuple(r["ctx"]): r for r in rules["marks"]}
UPDATED = set()


def clusters(sh, g):
    """logical clusters: list of lists of indexes into g (visual order, so logical = reversed)."""
    out = []
    for i in reversed(range(len(g))):
        if g[i][0] not in sh.marks or not out:
            out.append([i])
        else:
            out[-1].append(i)
    return out


def is_stop(name):
    return name[:5] == "uni06" and name[5:] in ("D6", "D7", "D8", "D9", "DA", "DB", "DC")


def alone_y(sh, w, g, cl, k_sign, k_mark):
    """y offset of the mark when the stop sign is left out of the word."""
    sign_ch = chr(int(g[cl[k_sign]][0][3:], 16))
    ci = w.index(sign_ch, g[cl[0]][1])
    w2 = w[:ci] + w[ci + 1:]
    g2, _ = sh.shape(w2)
    cm = g[cl[k_mark]][1]
    cm = cm - 1 if cm > ci else cm
    for x in g2:
        if x[0] == g[cl[k_mark]][0] and x[1] == cm:
            return x[2], x[3]
    return None


SIGN_GAP = {"uni06D6": 584, "uni06D7": 840, "uni06D8": 888, "uni06D9": 1160, "uni06DA": 696,
            "uni06DB": 984, "uni06DC": 272}   # median clearance of each sign over the ink beneath it


def sign_drop(sh, w, g, cl, k_sign, pl):
    """dy that puts the sign at its usual clearance above the ink left once the sign is removed."""
    name = g[cl[k_sign]][0]
    sign_ch = chr(int(name[3:], 16))
    ci = w.index(sign_ch, g[cl[0]][1])
    g2, _ = sh.shape(w[:ci] + w[ci + 1:])
    x0, y0, x1, y1 = bbox(pl[cl[k_sign]])
    top = None
    for x in g2:
        p = sh.placed(x)
        if p is None:
            continue
        A, ax, ay = p
        lo, hi = max(ax, x0), min(ax + A.shape[1], x1 + 1)
        if lo >= hi:
            continue
        ys = np.nonzero(A[:, lo - ax:hi - ax].any(axis=1))[0]
        if len(ys):
            t = ys.max() + ay
            top = t if top is None else max(top, t)
    if top is None:
        return 0
    want = top * SCALE + SIGN_GAP[name]
    return int(round((want - y0 * SCALE) / 8) * 8)


def shifted(p, dy_px):
    return (p[0], p[1], p[2] + dy_px)


def fix_word(sh, w, changed):
    g, _ = sh.shape(w)
    pl = [sh.placed(x) for x in g]
    found = False
    for cl in clusters(sh, g):
        ctx = tuple(g[i][0] for i in cl)
        marks = [k for k, i in enumerate(cl) if g[i][0] in sh.marks and pl[i] is not None]
        for bi, kb in enumerate(marks):
            b = pl[cl[kb]]
            # a mark that HarfBuzz ordered after a stop sign gets stacked on top of it; put it back
            prev = marks[bi - 1] if bi else None
            if prev is not None and is_stop(g[cl[prev]][0]) and not is_stop(g[cl[kb]][0]):
                y_alone = alone_y(sh, w, g, cl, prev, kb)
                if y_alone is not None and (ctx, kb) not in UPDATED:
                    x_alone, y_alone = y_alone
                    UPDATED.add((ctx, kb))
                    r = by_ctx.setdefault(ctx, {"ctx": list(ctx), "moves": {}})
                    dy = y_alone - g[cl[kb]][3]
                    dx = x_alone - g[cl[kb]][2]
                    if (dx or dy) and str(kb) not in r["moves"]:
                        r["moves"][str(kb)] = [dx, dy]
                        # lower the sign to the usual distance above what is now beneath it
                        ds = sign_drop(sh, w, g, cl, prev, pl)
                        if ds:
                            r["moves"][str(prev)] = [0, ds]
                        changed.append((w, "displaced", ctx, kb, dy))
                        found = True
                continue
            earlier = [pl[cl[ka]] for ka in marks[:bi_pos(marks, kb)]]
            if not any(overlap(a, b) >= IN_CLUSTER_MIN for a in earlier):
                continue
            others = [pl[cl[k2]] for k2 in marks if k2 != kb]
            base = pl[cl[0]]
            base0 = overlap(base, b)
            by = (bbox(b)[1] + bbox(b)[3]) / 2
            order = (1, -1) if by >= 0 else (-1, 1)
            dyp = None
            for k in range(1, 90):
                for sgn in order:
                    sb = shifted(b, sgn * k * STEP)
                    if all(overlap(o, sb) == 0 for o in others) and overlap(base, sb) <= base0 + 4:
                        dyp = sgn * (k + MARGIN) * STEP * SCALE
                        break
                if dyp is not None:
                    break
            if dyp is None:
                changed.append((w, "stuck", ctx, kb))
                found = True
                continue
            if (ctx, kb) in UPDATED:        # one adjustment per rule and iteration
                found = True
                continue
            UPDATED.add((ctx, kb))
            r = by_ctx.setdefault(ctx, {"ctx": list(ctx), "moves": {}})
            m = r["moves"].get(str(kb), [0, 0])
            r["moves"][str(kb)] = [m[0], max(-1800, min(1800, m[1] + dyp))]
            changed.append((w, "ovl", ctx, kb, dyp))
            found = True
    return found


def bi_pos(marks, kb):
    return marks.index(kb)


if __name__ == "__main__":
    iters = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    todo = list(words)
    for it in range(iters):
        rules = {"marks": list(by_ctx.values())}
        sh = Shaper(build({**rules, **KERN}))
        changed, bad = [], []
        UPDATED.clear()
        for w in todo:
            if fix_word(sh, w, changed):
                bad.append(w)
        print("iter", it, "problem words", len(bad), "rules", len(by_ctx), flush=True)
        if not bad:
            break
        todo = bad
        json.dump({"marks": list(by_ctx.values())}, open(RULES, "w"), ensure_ascii=False)
    json.dump({"marks": list(by_ctx.values())}, open(RULES, "w"), ensure_ascii=False)
