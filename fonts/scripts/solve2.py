"""Second pass: every mark that is closer to a dot, a letter or another mark than print allows (clearance.py), in
the plain text and in words stretched with tatweel.  Extends rules.json.

usage: solve2.py [iterations] [WORDS.json]     WORDS: stretched words to use instead of the generated ones

A rule has the letter with its marks as input.  What it depends on is context, which a rule does not consume: the
neighbour that is in the way, and the tatweel after the letter, because the marks slide with it.  The mark that moves
is put at the nearest place where it is clear of everything around it.
"""
import sys, os, json, collections, itertools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely.affinity import translate
from paths import *
from fontlib import corpus_words
from clearance import *
import patch

STEP = 16
CARRIER = {"shaddah": 0, "glyph00053": 0, "glyph00054": 1, "uni0670": 0}      # marks that carry the next one, and its class
SKIP = ("uni0670.mid", "uni0670.tall")                    # 2:72, placed by hand
def price(d):
    """sideways costs more: a mark that slides over the next letter is read with it"""
    return 1.6 * abs(d[0]) + abs(d[1])


def grid(x, down, up):
    return sorted(((dx, dy) for dx in range(-x, x + 1, STEP) for dy in range(-down, up + 1, STEP)), key=price)


MOVES, FAR = grid(192, 240, 400), grid(256, 640, 720)
OUT = grid(256, 1200, 720)                                # under the bowl of a final ain
LIMIT = {"dot": DOT, "letter": LETTER, "mark": MARK}


class Rules:
    def __init__(self, rules):
        self.by = collections.defaultdict(dict)
        for r in rules:
            self.put(tuple(r.get("back", [])), tuple(r["ctx"]), tuple(r.get("ahead", [])), r["moves"])

    def put(self, back, ctx, ahead, moves):
        self.by[ctx[0]][back, ctx, ahead] = {str(k): list(v) for k, v in moves.items() if v[0] or v[1]}

    def match(self, names, b):
        """the moves in force for the letter at index b: patch.py puts the longest rule first"""
        best, size = {}, -1
        for (back, ctx, ahead), m in self.by.get(names[b], {}).items():
            n = len(back) + len(ctx) + len(ahead)
            e = b + len(ctx)
            if n > size and names[b:e] == ctx and names[max(0, b - len(back)):b] == back and names[e:e + len(ahead)] == ahead:
                best, size = m, n
        return best

    def dump(self):
        out = []
        for d in self.by.values():
            for (back, ctx, ahead), m in d.items():
                r = {"ctx": list(ctx), "moves": m}
                if back: r["back"] = list(back)
                if ahead: r["ahead"] = list(ahead)
                out.append(r)
        return out


def below(g):
    return g.startswith(("kasra", "uni065B", "uni06ED", "uni06E3", "glyph00303", "glyph00383"))


def group(gl, i, marks):
    """a mark and the marks that hang on it"""
    out = [i]
    while gl[out[-1]][0] in CARRIER and out[-1] + 1 < len(gl) and gl[out[-1] + 1][0] in marks \
            and below(gl[out[-1] + 1][0]) == bool(CARRIER[gl[out[-1]][0]]):
        out.append(out[-1] + 1)
    return out


def solve_pair(P, gl, i, j, kind):
    """{mark index: (dx, dy)}: the cheapest move that clears the pair and crowds nothing else"""
    parts = P.place(gl)
    def fits(moved, scale):
        own = [(x, translate(p, *moved[x])) for x, k, p in parts if x in moved]
        for x, p in own:
            a = p.bounds
            for y, k, q in parts:
                if y in moved or (k != "mark" and gl[x][0] in ON_LETTER):
                    continue
                m, b = LIMIT[k] * scale, q.bounds
                if a[0] - b[2] < m and b[0] - a[2] < m and a[1] - b[3] < m and b[1] - a[3] < m and p.distance(q) < m:
                    return False
        if len({moved[x] for x in moved}) > 1:                # two groups moved: also against each other
            for (x, p), (y, q) in itertools.combinations(own, 2):
                if moved[x] != moved[y] and p.distance(q) < MARK * scale:
                    return False
        return True
    # as clear as print if there is room nearby, then a little less, then further away
    for scale, moves in ((1, MOVES), (.8, MOVES), (.6, MOVES), (1, FAR), (.8, FAR), (.6, FAR), (.5, FAR), (.25, FAR), (.8, OUT)):
        best = None
        gi = group(gl, i, P.me.marks)
        choices = [gi]
        if kind == "mark":
            gj = group(gl, j, P.me.marks)
            choices = [gj] if j in gi else [gi] if i in gj else [gi, gj]
        for g in choices:
            for d in moves:
                c = price(d)
                if best and c >= best[0]:
                    break
                if fits({x: d for x in g}, scale):
                    best = c, {g[0]: d}
                    break
        if len(choices) == 2:                                 # both aside, half each
            for x in range(STEP, 193, STEP):
                if best and 2 * x >= best[0]:
                    break
                s = 1 if gl[i][1] >= gl[j][1] else -1
                a, b = (s * x, 0), (-s * x, 0)
                if fits({**{y: a for y in gi}, **{y: b for y in gj}}, scale):
                    best = 2 * x, {i if i == gi[0] else gi[0]: a, gj[0]: b}
                    break
        if best:
            return best[1]
    return {}


def main():
    iters = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    base = json.load(open(RULES))["marks"]
    cfg = {"print": json.load(open(PRINT_JSON)), "tatweel": json.load(open(TATWEEL_JSON))}
    manual = json.load(open(MANUAL_JSON))
    R = Rules(base)
    plain = list(corpus_words(CORPUS))
    extra = json.load(open(sys.argv[2])) if len(sys.argv) > 2 else [v for w in plain for v in stretched(w)]
    words, full = list(dict.fromkeys(plain + extra)), collections.Counter()
    todo = words
    for it in range(iters):
        P = Parts(patch.build(dict(cfg, marks=R.dump() + manual)))
        seen, touched, bad, pairs = {}, {}, [], 0
        for w in todo:
            gl = P.me.shape(w)[0]
            names = tuple(g[0] for g in gl)
            if any(n in SKIP for n in names):
                continue
            close = close_pairs(P, gl)
            if not close:
                continue
            bad.append(w)
            heads = [x for x, n in enumerate(names) if n not in P.me.marks] + [len(names)]
            letter = lambda x: max(h for h in heads if h <= x)
            done = set()
            for _, i, j, kind, _ in sorted(close, key=lambda c: -c[0]):
                a, b = letter(i), letter(j)
                if a in done or (kind == "mark" and b in done):
                    continue
                def after(h):                                  # the letter that follows, over the tatweel
                    e = next(x for x in heads if x > h)
                    t = e
                    while t < len(names) and names[t] == "tatweel":
                        t += 1
                    return e, t
                def context(h, other):
                    e, t = after(h)
                    lo, hi = h, e
                    if t > e and names[h] != "tatweel":
                        hi = min(t + 1, len(names))            # how far it is stretched, up to the next letter
                    if other < h:
                        lo = other
                    elif other > h:
                        hi = max(hi, next(x for x in heads if x > other))
                    if full[h_key(h)] > 1:                     # rules that keep undoing each other: whole surroundings
                        p = max([x for x in heads if x < h], default=h)
                        while p > 0 and names[p] == "tatweel":
                            p = max(x for x in heads if x < p)
                        n = next((x for x in heads if x > t), t)
                        lo, hi = min(lo, p), max(hi, n)
                    return names[lo:h], names[h:e], names[e:hi]
                def h_key(h):
                    return names[h:after(h)[0]]
                ka = context(a, b)
                if ka in touched:
                    continue
                pairs += 1
                moves = solve_pair(P, gl, i, j, kind)
                for m, d in moves.items():
                    h = letter(m)
                    k = context(h, b if h == a else a)
                    if k in touched:
                        continue
                    now = {x: list(v) for x, v in R.match(names, h).items()}
                    o = now.get(str(m - h), [0, 0])
                    now[str(m - h)] = [o[0] + d[0], o[1] + d[1]]
                    touched[k] = now
                    done.add(h)
        for k, m in touched.items():
            if k in seen: continue
            if it > 2:
                full[k[1]] += 1
            R.put(*k, m)
        print("iter", it, "crowded words", len(bad), "of", len(todo), "rules", len(R.dump()), flush=True)
        json.dump({"marks": R.dump()}, open(RULES, "w"), ensure_ascii=False)
        if not touched:
            break
        todo = bad if it % 3 != 2 else words                  # now and then everything: rules can match elsewhere


if __name__ == "__main__":
    main()
