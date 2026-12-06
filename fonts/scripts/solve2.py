"""Second pass: marks of neighbouring letters that touch or nearly touch (ink distance below MIN_GAP).
The mark that moves belongs to one cluster (base + marks).  Its rule has that cluster as input and the
colliding neighbour cluster as backtrack or lookahead, which a rule does not consume, so rules of
neighbouring clusters never block each other.  Extends rules.json.  usage: solve2.py [iterations]"""
import sys, json, collections
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *
from patch import build
import solve

MIN_GAP = 140         # units of clear space wanted between marks of neighbouring letters
MAX_SPLIT = 28        # px each mark may move sideways (8 units per px)
DXS = list(range(-40, 41, 2))      # px (8 units) tried horizontally
DYS = list(range(0, 61, 2))        # px upwards
rules = json.load(open(RULES))
single = {tuple(r["ctx"]): r for r in rules["marks"] if "back" not in r and "ahead" not in r}
ctxrules = {(tuple(r["ctx"]), tuple(r.get("back", [])), tuple(r.get("ahead", []))): r
            for r in rules["marks"] if "back" in r or "ahead" in r}


def gap(a, b):
    """ink distance in units; None when the boxes are further apart than MIN_GAP."""
    (A, ax, ay), (B, bx, by) = a, b
    dx = max(ax - (bx + B.shape[1]), bx - (ax + A.shape[1]), 0)
    dy = max(ay - (by + B.shape[0]), by - (ay + A.shape[0]), 0)
    if max(dx, dy) * SCALE >= MIN_GAP:
        return None
    return ink_distance(a, b)


def close(a, b):
    d = gap(a, b)
    return d is not None and d < MIN_GAP


def eff_moves(ctx, back, ahead):
    """moves in force for a cluster with these neighbours, chosen as patch.py chooses (largest context,
    earliest on a tie)."""
    best, size = single.get(ctx), -1
    for (c, bk, ah), r in ctxrules.items():
        if c == ctx and (not bk or bk == back) and (not ah or ah == ahead) and len(bk) + len(ah) > size:
            best, size = r, len(bk) + len(ah)
    return {k: list(v) for k, v in best["moves"].items()} if best else {}


def names(g, cl):
    return tuple(g[i][0] for i in cl)


def try_word(sh, w, log, touched):
    g, _ = sh.shape(w)
    pl = [sh.placed(x) for x in g]
    cls = solve.clusters(sh, g)
    cm = [[i for i in c[1:] if pl[i] is not None] for c in cls]
    owner = {i: n for n, c in enumerate(cm) for i in c}
    work = dict(enumerate(pl))
    moved = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0]))   # cluster -> mark -> delta
    nbr = collections.defaultdict(set)                                              # cluster -> colliding neighbours
    hit = False

    def center_x(p):
        b = bbox(p)
        return (b[0] + b[2]) / 2

    def ok_pos(mv, sp, others):
        base = work[cls[owner[mv]][0]]
        return overlap(base, sp) <= overlap(base, work[mv]) + 4 and all(overlap(work[o], sp) < 20 for o in others)

    for _ in range(16):
        bad = [(i, j) for c in range(len(cm) - 1) for i in cm[c] for j in cm[c + 1] if close(work[i], work[j])]
        if not bad:
            break
        hit = True
        i, j = bad[0]
        nbr[owner[i]].add(owner[j]); nbr[owner[j]].add(owner[i])
        left, right = (i, j) if center_x(work[i]) < center_x(work[j]) else (j, i)
        near = lambda m: [o for o in cm[max(owner[m] - 1, 0)] + cm[owner[m]] + cm[min(owner[m] + 1, len(cm) - 1)] if o != m]
        found = None
        for k in range(1, MAX_SPLIT + 1):         # both marks move apart, half each
            kl, kr = k // 2, k - k // 2
            sl = (work[left][0], work[left][1] - kl, work[left][2])
            sr = (work[right][0], work[right][1] + kr, work[right][2])
            if not close(sl, sr) and ok_pos(left, sl, [o for o in near(left) if o != right]) \
                    and ok_pos(right, sr, [o for o in near(right) if o != left]):
                found = [(left, -kl, 0), (right, kr, 0)]
                break
        if found is None:                         # sideways is not enough: one mark up
            best = None
            for mv, other in ((left, right), (right, left)):
                for dy in range(0, 121, 4):
                    for dx in range(-48, 49, 4):
                        if not dx and not dy:
                            continue
                        sp = (work[mv][0], work[mv][1] + dx, work[mv][2] + dy)
                        if not close(sp, work[other]) and ok_pos(mv, sp, [o for o in near(mv) if o != other]):
                            if best is None or abs(dx) + dy < best[0]:
                                best = (abs(dx) + dy, mv, dx, dy)
            if best is None:
                log.append((w, "stuck")); break
            found = [(best[1], best[2], best[3])]
        for mv, dx, dy in found:
            work[mv] = (work[mv][0], work[mv][1] + dx, work[mv][2] + dy)
            d = moved[owner[mv]][mv]; d[0] += dx * SCALE; d[1] += dy * SCALE
    for c, mm in moved.items():
        ctx = names(g, cls[c])
        back = names(g, cls[c - 1]) if c > 0 else ()          # the full neighbourhood, so that rules of
        ahead = names(g, cls[c + 1]) if c + 1 < len(cls) else ()   # one cluster never compete on a tie
        key = (ctx, back, ahead)
        if key in touched:
            continue
        touched.add(key)
        r = ctxrules.get(key)
        if r is None:
            r = {"ctx": list(ctx), "moves": eff_moves(ctx, back, ahead)}
            if back: r["back"] = list(back)
            if ahead: r["ahead"] = list(ahead)
            ctxrules[key] = r
        for mv, (dx, dy) in mm.items():
            k = str(cls[c].index(mv))
            o = r["moves"].get(k, [0, 0])
            r["moves"][k] = [o[0] + dx, o[1] + dy]
    return hit


def save():
    json.dump({"marks": list(single.values()) + list(ctxrules.values())}, open(RULES, "w"), ensure_ascii=False)


if __name__ == "__main__":
    todo = list(solve.words)
    for it in range(int(sys.argv[1]) if len(sys.argv) > 1 else 5):
        sh = Shaper(build({"marks": list(single.values()) + list(ctxrules.values()), **solve.KERN}))
        touched, log = set(), []
        bad = [w for w in todo if try_word(sh, w, log, touched)]
        print("iter", it, "words with collisions", len(bad), "context rules", len(ctxrules), "stuck", len(log), flush=True)
        save()
        if not bad:
            break
        todo = bad
