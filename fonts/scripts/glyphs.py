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


# ---- dagger alef drawn as a letter -------------------------------------------------------------
# In فَٱدَّٰرَٰٔۡتُمۡ (2:72) the Uthmani text stacks a dagger alef and a hamza above reh, and a dagger alef
# above a doubled dal.  Printed mushafs draw neither above the letter: the first alef stands after the
# dal, the second is a half-height alef that carries the hamza and the sukun.  Both are made here as
# spacing letters (class base, own advance) taken from existing outlines, and a GSUB rule swaps the
# mark for them.  The marks that belong to the alef (hamza, sukun, a short vowel) keep being drawn by the
# existing anchors above the preceding letter, so patch.py gets position rules that carry them across.
NON_JOINING = [0x0627, 0x062F, 0x0630, 0x0631, 0x0632, 0x0648]   # ا د ذ ر ز و : never join to the next letter
VOWELS = [0x064E, 0x064F, 0x0650]                                   # fatha damma kasra
SUKUN, SHADDA, HAMZA_ABOVE, DAGGER = 0x0652, 0x0651, 0x0654, 0x0670
MID = dict(name="uni0670.mid", src="arabicalef", sx=1.0, sy=884 / 1523, x=90, y=0, adv=500)
TALL = dict(name="uni0670.tall", src="uni0670", sx=1.3, sy=750 / 512, x=50, y=-577 * 750 / 512 + 340, adv=330)
# placement of hamza / sukun relative to where the anchors put them above the preceding letter
MID_MOVES = dict(hamza=(-887, 149), sukun=(-931, 638))


def _spacing_glyph(font, spec):
    glyf, order = font["glyf"], font.getGlyphOrder()
    gs = font.getGlyphSet()
    pen = TTGlyphPen(None)
    tp = TransformPen(pen, (spec["sx"], 0, 0, spec["sy"], spec["x"] - 80 * spec["sx"] * (spec["src"] == "arabicalef"), spec["y"]))
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    rec = DecomposingRecordingPen(gs)
    gs[spec["src"]].draw(rec)
    rec.replay(tp)
    g = pen.glyph()
    g.recalcBounds(glyf)
    font.setGlyphOrder(order + [spec["name"]])
    glyf.glyphOrder = font.getGlyphOrder()
    glyf[spec["name"]] = g
    font["hmtx"][spec["name"]] = (spec["adv"], g.xMin)
    font["GDEF"].table.GlyphClassDef.classDefs[spec["name"]] = 1


def add_spaced_alefs(font):
    """Add the two letters and the GSUB rules.  Returns the GPOS mark rules for patch.build()."""
    from fontTools.ttLib.tables import otTables as ot
    cmap = font.getBestCmap()
    order0 = font.getGlyphOrder()
    _spacing_glyph(font, MID)
    _spacing_glyph(font, TALL)
    order = font.getGlyphOrder()
    name = lambda cp: cmap[cp]
    bases = []
    for cp in NON_JOINING:
        for n in (name(cp), name(cp) + "final"):
            if n in order0:
                bases.append(n)
    fathah, dammah, kasrah, sukun, shaddah, hamza, dagger = (name(c) for c in (0x64E, 0x64F, 0x650, SUKUN, SHADDA, HAMZA_ABOVE, DAGGER))
    gsub = font["GSUB"].table
    lookups = gsub.LookupList.Lookup

    def add(lk):
        lookups.append(lk)
        gsub.LookupList.LookupCount = len(lookups)
        return len(lookups) - 1

    def single(to):
        st = ot.SingleSubst(); st.mapping = {dagger: to}
        lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0, [st], 1
        return add(lk)

    s_mid, s_tall = single(MID["name"]), single(TALL["name"])
    rules, marks = [], []          # (backtrack nearest first, ahead, lookup)
    vows = [[]] + [[name(c)] for c in VOWELS]
    for b in bases:
        for v in vows:
            for sk in ([], [sukun]):
                logical = [b, hamza] + v + sk          # order HarfBuzz gives after its mark reordering
                rules.append((list(reversed(logical)), [], s_mid))
                moves = {}
                for i, g in enumerate(logical[1:]):
                    if g == hamza:
                        moves[str(i)] = list(MID_MOVES["hamza"])
                    elif g == sukun:
                        moves[str(i)] = list(MID_MOVES["sukun"])
                    else:        # a short vowel is attached to the hamza and travels with it: bring it back
                        moves[str(i)] = [-MID_MOVES["hamza"][0], 0]
                marks.append({"ctx": logical[1:] + [MID["name"]], "back": [b], "moves": moves})
    # the dal of 2:72: shadda + fatha + dagger alef, followed by reh + hamza ... dagger alef
    rules.append(([fathah, shaddah, name(0x062F)], [name(0x0631), hamza], s_tall))
    st = ot.ChainContextSubst(); st.Format = 1
    st.Coverage = ot.Coverage(); st.Coverage.glyphs = [dagger]
    rs = ot.ChainSubRuleSet(); rs.ChainSubRule = []
    for back, ahead, lk_id in sorted(rules, key=lambda r: -(len(r[0]) + len(r[1]))):
        cr = ot.ChainSubRule()
        cr.BacktrackGlyphCount, cr.Backtrack = len(back), back
        cr.InputGlyphCount, cr.Input = 1, []
        cr.LookAheadGlyphCount, cr.LookAhead = len(ahead), ahead
        rec = ot.SubstLookupRecord(); rec.SequenceIndex, rec.LookupListIndex = 0, lk_id
        cr.SubstLookupRecord, cr.SubstCount = [rec], 1
        rs.ChainSubRule.append(cr)
    rs.ChainSubRuleCount = len(rs.ChainSubRule)
    st.ChainSubRuleSet, st.ChainSubRuleSetCount = [rs], 1
    lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 6, 0, [st], 1
    chain = add(lk)
    calt = [fr for fr in gsub.FeatureList.FeatureRecord if fr.FeatureTag == "calt"][0].Feature
    calt.LookupListIndex.append(chain)
    calt.LookupCount = len(calt.LookupListIndex)
    return marks


def apply(font):
    strip_lines(font)
    borrow_braces(font)
    split_yeh_meem(font)


if __name__ == "__main__":
    import sys
    f = TTFont(os.path.join(os.path.dirname(HERE), "inputs", "me_quran.orig.ttf"))
    apply(f)
    f.save(sys.argv[1] if len(sys.argv) > 1 else "/tmp/glyphs_only.ttf")
