"""Check the patched font over the whole text: marks that touch each other, or lie on a letter, against the
original font.  usage: verify.py [FONT.ttf ...]"""
import sys, os, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fontlib import *

MIN = 6                                        # px of shared ink that count
ON_LETTER = {"glyph00053", "glyph00054"}       # hamza above and below: drawn on the connecting stroke
words = corpus_words(CORPUS)
for path in sys.argv[1:] or [ORIG, PATCHED]:
    sh = Shaper(path)
    count, found = collections.Counter(), collections.defaultdict(list)
    for w, loc in words.items():
        g, _ = sh.shape(w)
        pl = [sh.placed(x) for x in g]
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                a, b = g[i][0], g[j][0]
                n = (a in sh.marks) + (b in sh.marks)
                if not n or (n == 1 and {a, b} & ON_LETTER) or pl[i] is None or pl[j] is None:
                    continue
                o = overlap(pl[i], pl[j])
                if o >= MIN:
                    k = "mark on mark" if n == 2 else "mark on letter"
                    count[k] += 1
                    found[k].append((o, w, loc, a, b))
    print(os.path.basename(path), "words", len(words), dict(count))
    if path != ORIG:
        for k, v in found.items():
            for x in sorted(v, reverse=True)[:8]:
                print("  ", k, *x)
