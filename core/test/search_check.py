"""Checks core/quran_search.c against the whole text, in both spellings (`make search-check`).

usage: search_check.py DRIVER [words]

  1. every aya is searched for in full, typed in five ways. Each has to find itself.
  2. words: every word of the modern text is searched for as a whole word, and the result
     is compared with the ayas that have it (some minutes). Misses are errors. Extra ayas
     mostly are not: كتب is also how the text writes كِتَـٰب without the small alef.
"""
import collections, os, re, subprocess, sys, unicodedata

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "source")
MARKS = "\u064b-\u0653\u06d6-\u06ed"


def load(name):
    out = {}
    for line in open(os.path.join(SRC, name), encoding="utf8"):
        p = line.rstrip("\n").split("|")
        if len(p) == 3:
            t = p[2].split()
            if p[1] == "1" and p[0] not in ("1", "9"):
                t = t[4:]                                  # the basmala is not part of the aya
            out[f"{p[0]}.{p[1]}"] = " ".join(t)
    return out


def search(targets):
    r = subprocess.run([sys.argv[1]], input="\n".join(targets) + "\n", capture_output=True, text=True, check=True)
    return [set(line.split()[1:]) for line in r.stdout.splitlines()]


def no_stops(t):
    return re.sub(r"\s+", " ", re.sub("[ۖۗۘۙۚۛۜ۩](?= |$)", "", t)).strip()


uthmani, modern = load("quran-uthmani.txt"), load("quran-simple-clean.txt")
failed = 0
for name, text, typed in (
        ("modern", modern, lambda t: t),
        ("modern, no hamza on the alef", modern, lambda t: re.sub("[أإآ]", "ا", t)),
        ("Uthmani, all marks", uthmani, lambda t: unicodedata.normalize("NFKC", t)),
        ("Uthmani, small alef only", uthmani, lambda t: re.sub(f"[{MARKS}]", "", no_stops(t))),
        ("Uthmani, no marks", uthmani, lambda t: re.sub(f"[{MARKS}\u0640\u0654\u0670]", "", no_stops(t)))):
    missed = [k for k, r in zip(text, search([typed(t) for t in text.values()])) if k not in r]
    failed += len(missed)
    print(f"{name}: {len(text) - len(missed)} of {len(text)} ayas found", *missed[:10])

if "words" in sys.argv[2:]:
    where = collections.defaultdict(set)
    for k, t in modern.items():
        for w in t.split():
            where[w].add(k)
    words, exact, missed, extra = sorted(where), 0, [], []
    for w, r in zip(words, search([f" {w} " for w in words])):
        exact += r == where[w]
        if where[w] - r: missed.append((w, sorted(where[w] - r)[:3]))
        if r - where[w]: extra.append((len(r - where[w]), w))
    failed += len(missed)
    print(f"{len(words)} words: {exact} find exactly their ayas, {len(missed)} miss some, {len(extra)} find more")
    for m in missed: print("  missed", *m)
    print("  most extra ayas:", *(f"{w} +{n}" for n, w in sorted(extra, reverse=True)[:20]))
sys.exit(1 if failed else 0)
