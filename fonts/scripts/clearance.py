"""How close marks come to dots, letters and other marks, over the text as it is drawn: plain, and stretched with
tatweel.

usage: clearance.py [FONT.ttf ...] [WORDS.json]     WORDS: a list of words (default: the plain text, and every
       word with 1 to 3 tatweel after each letter that can take them)

The limits come from the printed mushaf: measured there with print_compare.py, 1 mark in 100 comes closer than
about 100 units to a dot, and 1 in 100 closer than about 85 to a letter."""
import sys, os, json, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely.geometry import Polygon
from shapely.affinity import translate
from shapely.prepared import prep
from paths import *
from fontlib import corpus_words
from print_compare import MeQuran, _is_dot

DOT, LETTER, MARK = 100, 80, 80
SLACK = 8                                          # one step of the solvers
ON_LETTER = {"glyph00053", "glyph00054"}           # hamza above and below: drawn on the connecting stroke
TATWEEL = "\u0640"
JOINING = set("بتثجحخسشصضطظعغفقكلمنهيىئ")          # letters that can be followed by tatweel


def stretched(w, most=3):
    """w with n tatweel after each letter in turn, and after every one of them at once"""
    spots = []
    for i, c in enumerate(w):
        if c in JOINING:
            j = i + 1
            while j < len(w) and not ("\u0621" <= w[j] <= "\u064a" and not "\u064b" <= w[j] <= "\u0652" or w[j] == "\u0671"):
                j += 1
            if j < len(w) and TATWEEL not in w[i:j + 1] and not (c == "ل" and w[j] in "اأإآٱ"):
                spots.append(j)
    for n in range(1, most + 1):
        for one in [[s] for s in spots] + ([spots] if len(spots) > 1 else []):
            out = w
            for s in reversed(one):
                out = out[:s] + TATWEEL * n + out[s:]
            yield out


class Parts:
    """the placed parts of a word: (glyph index, kind, polygon)"""
    def __init__(self, font):
        self.me, self.geo = font if isinstance(font, MeQuran) else MeQuran(font), {}

    def shapes(self, g):
        if g not in self.geo:
            mark = g in self.me.marks
            self.geo[g] = [("mark" if mark else "dot" if j and _is_dot(c) else "letter", Polygon(c["poly"]).buffer(0))
                           for j, c in enumerate(self.me.comps(g))]
        return self.geo[g]

    def place(self, gl):
        return [(i, k, translate(p, x, y)) for i, (g, x, y, _, _) in enumerate(gl) for k, p in self.shapes(g)]


def close_pairs(P, gl):
    """[(shortfall, mark index, other index, kind, distance)] for every pair closer than its limit"""
    parts, out = P.place(gl), []
    box = [p.bounds for _, _, p in parts]
    limit = {"dot": DOT, "letter": LETTER, "mark": MARK}
    for a, (i, ka, pa) in enumerate(parts):
        if ka != "mark":
            continue
        for b, (j, kb, pb) in enumerate(parts):
            if i == j or (kb == "mark" and b < a) or (kb != "mark" and gl[i][0] in ON_LETTER):
                continue
            m = limit[kb]
            A, B = box[a], box[b]
            if A[0] - B[2] >= m or B[0] - A[2] >= m or A[1] - B[3] >= m or B[1] - A[3] >= m:
                continue
            d = pa.distance(pb)
            if d < m - SLACK:
                out.append((m - d, i, j, kb, d))
    return out


if __name__ == "__main__":
    fonts = [a for a in sys.argv[1:] if a.endswith(".ttf")] or [PATCHED]
    lists = [a for a in sys.argv[1:] if a.endswith(".json")]
    words = json.load(open(lists[0])) if lists else \
        sorted({v for w in corpus_words(CORPUS) for v in [w, *stretched(w)]})
    for font in fonts:
        P, count, worst, bad = Parts(font), collections.Counter(), {}, 0
        for w in words:
            gl = P.me.shape(w)[0]
            c = close_pairs(P, gl)
            bad += bool(c)
            for s, i, j, k, d in c:
                between = [gl[x][0] for x in range(min(i, j) + 1, max(i, j)) if gl[x][0] not in P.me.marks]
                own = j < i and not between
                key = (gl[i][0], "own" if own else "next", k)
                count[key] += 1
                if key not in worst or d < worst[key][0]:
                    worst[key] = (d, w, gl[j][0])
        print(f"{os.path.basename(font)}: {bad} of {len(words)} words with something too close, {sum(count.values())} pairs")
        for k, n in count.most_common(24):
            print("  %-22s %-5s %-7s %6d   closest %4.0f  %s  (%s)" % (*k, n, *worst[k]))
