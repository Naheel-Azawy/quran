"""Digits and ornate braces cleanup for me_quran.

1. The ten Arabic-Indic digits (U+0660..U+0669) lose the overline and
   underline contours that made them work as aya numbers, and are
   scaled by DIGIT_SCALE about the baseline.
2. U+FD3E and U+FD3F are replaced by the ornate parentheses of Amiri
   (SIL OFL 1.1), scaled to me_quran's proportions. The originals were
   half-markers that only worked around a number.

apply(font) edits a TTFont in place and is called from patch.build().
"""
import os
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

HERE = os.path.dirname(os.path.abspath(__file__))
DONOR = os.environ.get("BRACE_DONOR",
        "/usr/share/fonts/opentype/fonts-hosny-amiri/Amiri-Regular.ttf")
DIGITS = [0x0660 + i for i in range(10)]
BRACES = {0xFD3E: 0xFD3E, 0xFD3F: 0xFD3F}   # target code point: donor code point
# Amiri alef is 695 units tall at 1000 upem, me_quran alef 1523 at 2048.
SCALE = 1523 / 695 * 1.0                     # donor unit -> me_quran unit, about 2.19
DIGIT_SCALE = 1.6                            # digits were small beside letters once the lines were gone
SIDE = 120                                   # side bearing of each brace in font units


def strip_lines(font):
    glyf, cmap = font["glyf"], font.getBestCmap()
    for cp in DIGITS:
        name = cmap[cp]
        g = glyf[name]
        coords, ends, flags = g.getCoordinates(glyf)
        start, keep = 0, []
        for e in ends:
            ys = [p[1] for p in coords[start:e + 1]]
            if max(ys) < 900 and min(ys) > -100:
                keep.append((start, e))
            start = e + 1
        pen = TTGlyphPen(None)
        gs = font.getGlyphSet()
        # redraw only the kept contours
        from fontTools.pens.recordingPen import RecordingPen
        rec = RecordingPen()
        gs[name].draw(rec)
        contours, cur = [], []
        for op, args in rec.value:
            cur.append((op, args))
            if op in ("closePath", "endPath"):
                contours.append(cur); cur = []
        out = []
        for c in contours:
            pts = [p for op, a in c for p in a if p is not None]
            ys = [p[1] for p in pts]
            if max(ys) < 900 and min(ys) > -100:
                out.append(c)
        if len(out) < 1 or len(out) > 3:
            raise SystemExit(f"{name}: unexpected contour count {len(out)}")
        tp = TransformPen(pen, (DIGIT_SCALE, 0, 0, DIGIT_SCALE, 0, 0))
        for c in out:
            for op, a in c:
                getattr(tp, op)(*a)
        glyf[name] = pen.glyph()
        glyf[name].recalcBounds(glyf)
        adv, _ = font["hmtx"][name]
        font["hmtx"][name] = (int(round(adv * DIGIT_SCALE)), glyf[name].xMin)


def borrow_braces(font, donor_path=DONOR):
    donor = TTFont(donor_path)
    dgs, dcmap = donor.getGlyphSet(), donor.getBestCmap()
    glyf, cmap = font["glyf"], font.getBestCmap()
    for cp, dcp in BRACES.items():
        dname = dcmap[dcp]
        bp = BoundsPen(dgs)
        dgs[dname].draw(bp)
        x0, y0, x1, y1 = bp.bounds
        name = cmap[cp]
        pen = TTGlyphPen(None)
        # scale, then move ink so its left edge sits at SIDE
        tp = TransformPen(pen, (SCALE, 0, 0, SCALE, SIDE - x0 * SCALE, 0))
        dgs[dname].draw(tp)
        g = pen.glyph()
        g.recalcBounds(glyf)
        glyf[name] = g
        font["hmtx"][name] = (int(round(g.xMax + SIDE)), g.xMin)


def split_yeh_meem(font):
    """alef maksura (medial) + final meem is ligated into glyph00427, a single
    glyph that has no anchors. In بِأَيَّىٰمِ (14:5) the dagger alef and the kasra
    both land on that glyph at its origin: the alef ends up beside the meem and
    the kasra is hidden. Without the ligature the two letters stay separate and
    their marks attach to the right letter. No other word of the text has the
    sequence."""
    drop = ("alefmaksura.medi", "meemfinal", "glyph00427")
    n = 0
    for lk in font["GSUB"].table.LookupList.Lookup:
        for st in lk.SubTable:
            st = getattr(st, "ExtSubTable", st)
            if type(st).__name__ != "LigatureSubst":
                continue
            for first, ligs in st.ligatures.items():
                keep = [lg for lg in ligs if not (first == drop[0] and lg.Component == [drop[1]] and lg.LigGlyph == drop[2])]
                n += len(ligs) - len(keep)
                st.ligatures[first] = keep
            st.ligatures = {k: v for k, v in st.ligatures.items() if v}
    if n != 1:
        raise SystemExit(f"split_yeh_meem: expected one ligature, removed {n}")


def apply(font):
    strip_lines(font)
    borrow_braces(font)
    split_yeh_meem(font)


if __name__ == "__main__":
    import sys
    f = TTFont(os.path.join(os.path.dirname(HERE), "inputs", "me_quran.orig.ttf"))
    apply(f)
    f.save(sys.argv[1] if len(sys.argv) > 1 else "/tmp/glyphs_only.ttf")
