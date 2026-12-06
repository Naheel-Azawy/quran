"""Make the shipped me_quran: me_quran.patched.ttf minus what the app never uses.

1. Drops the Visual TrueType source tables (TSI*), which are editor data and
   about three quarters of the original file.
2. Subsets to the characters of the Quran text files in data/, the non-ASCII
   characters of the UI sources, the Arabic-Indic digits, the ornate braces and
   a few joiners. Glyphs reached through GSUB (forms, ligatures) are kept by
   closure, and all layout features stay, so shaping does not change.
3. Writes woff2.

Usage: python3 slim.py [out.woff2]      (default: the shipped file in clients/web/public/res/fonts/)
"""
import glob, os, sys
from fontTools.ttLib import TTFont
from fontTools import subset

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import *
EXTRA = {0x20, 0xA0, 0x200C, 0x200D, 0x200E, 0x200F, 0xFD3E, 0xFD3F, 0x06DD, 0x06DE}
EXTRA |= set(range(0x0660, 0x066A))


def wanted():
    cps = set(EXTRA)
    for pat in ("data/source/*.txt", "data/curated/*.txt"):
        for p in glob.glob(os.path.join(ROOT, pat)):
            cps |= {ord(c) for c in open(p, encoding="utf8").read()}
    for pat in ("clients/web/src/**/*.js", "clients/web/public/*.html", "clients/web/public/res/*.svg"):
        for p in glob.glob(os.path.join(ROOT, pat), recursive=True):
            cps |= {ord(c) for c in open(p, encoding="utf8").read() if ord(c) > 127}
    return cps


def slim(src, cps):
    opts = subset.Options()
    opts.layout_features = ["*"]
    opts.glyph_names = False
    opts.notdef_outline = True
    opts.hinting = False
    opts.name_IDs = [1, 2, 3, 4, 6]
    opts.drop_tables += ["TSI0", "TSI1", "TSI2", "TSI3", "TSI5", "TSIV", "TSIP", "TSIS", "TSID", "TSIC"]
    font = TTFont(src)
    s = subset.Subsetter(opts)
    s.populate(unicodes=cps)
    s.subset(font)
    return font


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else SHIPPED
    font = slim(PATCHED, wanted())
    font.flavor = "woff2"
    font.save(out)
    print("wrote", out, os.path.getsize(out), "bytes,", len(font.getGlyphOrder()), "glyphs")
