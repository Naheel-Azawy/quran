"""Build the patched me_quran.ttf from me_quran.orig.ttf and rules.json.

rules.json:
  {"marks": [{"ctx": [glyph names, logical order, base first], "moves": {"<index in ctx>": [dx, dy]},
              "back": [glyphs of the cluster before, logical order], "ahead": [glyphs of the cluster after]}],
   ...}
print.json (print_fit.py): mark heights and letter spacing taken from the printed mushaf, see shift_anchors
and add_kern.
usage: patch.py [OUT.ttf]
"""
import sys, json, collections
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables as ot

import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from paths import *


def cov(glyphs, order):
    c = ot.Coverage()
    c.glyphs = sorted(set(glyphs), key=order.index)
    return c


def build(rules, orig=None):
    f = TTFont(orig or ORIG)
    import glyphs
    rules = dict(rules)
    spaced = glyphs.add_spaced_alefs(f)
    rules["marks"] = list(rules.get("marks", [])) + spaced
    order = f.getGlyphOrder()
    gpos = f["GPOS"].table
    lookups = gpos.LookupList.Lookup
    marks = sorted({g for g, c in f["GDEF"].table.GlyphClassDef.classDefs.items() if c == 3}, key=order.index)
    if rules.get("print"):
        shift_anchors(f, rules["print"])
        for r in spaced:                         # these are measured from the original anchors: take the shift out
            letter = next((d for d in rules["print"]["letters"] if d[:3] == [r["back"][-1], 0, 0]), [0] * 5)
            for i, (dx, dy) in list(r["moves"].items()):
                g = r["ctx"][int(i)]
                if g in ("glyph00053", "sukun"):
                    r["moves"][i] = [dx - letter[3], dy - letter[4] - rules["print"]["marks"].get(g, 0)]
                else:                            # a vowel on the hamza
                    r["moves"][i] = [dx, dy - letter[4] - rules["print"]["marks"].get("glyph00053", 0)
                                     - rules["print"]["stacked"].get(g, 0)]

    def add(lk):
        lookups.append(lk)
        gpos.LookupList.LookupCount = len(lookups)
        return len(lookups) - 1

    # ---- single-position lookups, one per distinct (dx, dy)
    single = {}
    def single_for(dx, dy):
        if (dx, dy) in single:
            return single[(dx, dy)]
        st = ot.SinglePos()
        st.Format = 1
        st.Coverage = cov(marks, order)
        st.ValueFormat = 0x3
        st.Value = ot.ValueRecord()
        st.Value.XPlacement, st.Value.YPlacement = dx, dy
        lk = ot.Lookup()
        lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0, [st], 1
        single[(dx, dy)] = add(lk)
        return single[(dx, dy)]

    mark_rules = rules.get("marks", [])
    if mark_rules:
        bysecond = collections.defaultdict(list)
        for r in mark_rules:
            bysecond[r["ctx"][0]].append(r)
        def size(r):
            return len(r["ctx"]) + len(r.get("back", [])) + len(r.get("ahead", []))
        # a subtable holds 64 KB at most: fill several, each letter wholly in one of them
        groups, room = [[]], 0
        for g in sorted(bysecond, key=order.index):
            need = sum(24 + 2 * size(r) + 4 * len(r["moves"]) for r in bysecond[g])
            if room + need > 40000 and groups[-1]:
                groups.append([]); room = 0
            groups[-1].append(g); room += need
        subtables = []
        for firsts in groups:
            st = ot.ChainContextPos()
            st.Format = 1
            st.Coverage = cov(firsts, order)
            st.ChainPosRuleSet = []
            for g in firsts:
                rs = ot.ChainPosRuleSet()
                rs.ChainPosRule = []
                for r in sorted(bysecond[g], key=lambda r: -size(r)):
                    cr = ot.ChainPosRule()
                    back = list(reversed(r.get("back", [])))      # nearest glyph first
                    cr.BacktrackGlyphCount, cr.Backtrack = len(back), back
                    cr.InputGlyphCount, cr.Input = len(r["ctx"]), r["ctx"][1:]
                    cr.LookAheadGlyphCount, cr.LookAhead = len(r.get("ahead", [])), list(r.get("ahead", []))
                    cr.PosLookupRecord = []
                    for idx, (dx, dy) in sorted(r["moves"].items(), key=lambda kv: int(kv[0])):
                        pr = ot.PosLookupRecord()
                        pr.SequenceIndex, pr.LookupListIndex = int(idx), single_for(dx, dy)
                        cr.PosLookupRecord.append(pr)
                    cr.PosCount = len(cr.PosLookupRecord)
                    rs.ChainPosRule.append(cr)
                rs.ChainPosRuleCount = len(rs.ChainPosRule)
                st.ChainPosRuleSet.append(rs)
            st.ChainPosRuleSetCount = len(st.ChainPosRuleSet)
            subtables.append(st)
        lk = ot.Lookup()
        lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0, subtables, len(subtables)
        chain_id = add(lk)
        mkmk = [fr for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == "mkmk"][0].Feature
        # single lookups are only called from the chain rule, so only the chain lookup is listed
        mkmk.LookupListIndex.append(chain_id)
        mkmk.LookupCount = len(mkmk.LookupListIndex)

    if rules.get("print") and rules["print"].get("kern"):
        add_kern(f, gpos, order, rules["print"], add)
    if rules.get("print") and rules["print"].get("alef"):
        add_alef(f, gpos, order, add, rules["print"]["alef"])
    if rules.get("tatweel"):
        add_tatweel_centering(f, gpos, order, add, marks, rules["tatweel"])
    glyphs.apply(f)
    return f


def shift_anchors(f, cfg):
    """Move the marks to where the printed mushaf has them (print_fit.py) by editing the anchors that are
    already in the font: no new rules, no extra bytes.

    letters  [glyph, component, class (0 above, 1 below), dx, dy]
    marks    {mark: dy}, on top of the shift of the letter
    stacked  {mark: dy}, for a mark that sits on a shadda, relative to the shadda"""
    L = f["GPOS"].table.LookupList.Lookup
    move = {(g, c, k): (dx, dy) for g, c, k, dx, dy in cfg["letters"]}
    for i in (0, 1):
        for st in L[i].SubTable:
            for g, r in zip(st.MarkCoverage.glyphs, st.MarkArray.MarkRecord):
                r.MarkAnchor.YCoordinate -= cfg["marks"].get(g, 0)
            if i == 0:
                rows = [(g, [r.BaseAnchor]) for g, r in zip(st.BaseCoverage.glyphs, st.BaseArray.BaseRecord)]
            else:
                rows = [(g, [c.LigatureAnchor for c in a.ComponentRecord])
                        for g, a in zip(st.LigatureCoverage.glyphs, st.LigatureArray.LigatureAttach)]
            for g, comps in rows:
                for c, anchors in enumerate(comps):
                    for k, a in enumerate(anchors):
                        if a and (g, c, k) in move:
                            a.XCoordinate += move[g, c, k][0]
                            a.YCoordinate += move[g, c, k][1]
    for i in (2, 11):                                    # marks on a shadda
        for st in L[i].SubTable:
            for g, r in zip(st.Mark1Coverage.glyphs, st.Mark1Array.MarkRecord):
                r.MarkAnchor.YCoordinate -= cfg["stacked"].get(g, 0)


def add_alef(f, gpos, order, add, places):
    """A fatha followed by a dagger alef: the alef stands to the left of the letter, as in print, not on the
    fatha.  places: {letter: [dx, dy]} (print_fit.py)."""
    cmap = f.getBestCmap()
    fathah, shaddah, dagger = cmap[0x64E], cmap[0x651], cmap[0x670]
    by, subtables = collections.defaultdict(list), []
    for g, d in places.items():
        by[tuple(d)].append(g)
    for (dx, dy), letters in sorted(by.items()):
        sp = ot.SinglePos(); sp.Format, sp.ValueFormat = 1, 0x3
        sp.Coverage = cov([dagger], order)
        sp.Value = ot.ValueRecord(); sp.Value.XPlacement, sp.Value.YPlacement = dx, dy
        lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0, [sp], 1
        move = add(lk)
        for between in ([fathah], [fathah, shaddah]):                      # nearest glyph first
            st = ot.ChainContextPos(); st.Format = 3
            st.BacktrackCoverage = [cov([g], order) for g in between] + [cov(letters, order)]
            st.BacktrackGlyphCount = len(st.BacktrackCoverage)
            st.InputGlyphCount, st.InputCoverage = 1, [cov([dagger], order)]
            st.LookAheadGlyphCount, st.LookAheadCoverage = 0, []
            pr = ot.PosLookupRecord(); pr.SequenceIndex, pr.LookupListIndex = 0, move
            st.PosLookupRecord, st.PosCount = [pr], 1
            subtables.append(st)
    lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0, subtables, len(subtables)
    ident = add(lk)
    mkmk = [fr for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == "mkmk"][0].Feature
    mkmk.LookupListIndex.append(ident)
    mkmk.LookupCount = len(mkmk.LookupListIndex)


def add_tatweel_centering(f, gpos, order, add, marks, cfg):
    """Centre the marks of a letter over the letter and the tatweel that follow it.

    The web justification (and the command line printer) put tatweel after a letter and its marks, so the marks
    stay on the letter and the stretch has nothing above it.  Here a mark that is followed, in the same
    cluster, by N tatweel and then by a letter moves half the width of the N tatweel toward them.

    One contextual lookup, a chain subtable per (number of marks left in the cluster j, N):
        input      a mark
        lookahead  j marks, N tatweel, a glyph that is neither a mark nor a tatweel
    The lookahead must end in a letter: tatweel that is followed by marks (the tatweel of the text itself,
    e.g. رَحْمَـٰنِ) leave the marks of the letter where they are, because the dagger alef already sits on
    the tatweel.

    cfg: {"max": most tatweel in a row, "marks_after": most marks that can follow the first, "advance": width
          of the tatweel glyph, "carriers": [...]} (see below)
    A mark positioned relative to another mark (mark to mark attachment) already moves with it; a rule moving
    both would move it twice.  cfg["carriers"]: glyph name prefixes of the marks that carry the next mark (the
    shadda); a mark right after one of them is left alone, unless it is drawn below (cfg["below"], the kasra),
    which is not attached to it."""
    tat = f.getBestCmap()[0x640]
    adv = f["hmtx"][tat][0]
    skip = set(cfg.get("not_letters", []))  # spacing glyphs that stand for small marks (not a letter the run can end in)
    others = [g for g in order if g not in set(marks) and g != tat and g not in skip]
    # marks that sit on the previous mark (mark to mark attachment) travel with it: they are not moved again
    carriers = [g for g in order if any(g.startswith(p) for p in cfg.get("carriers", []))]
    not_carrier = [g for g in order if g not in set(carriers)]
    movers = list(marks)
    single = {}
    def single_for(n):
        if n not in single:
            st = ot.SinglePos(); st.Format = 1
            st.Coverage = cov(movers, order)
            st.ValueFormat = 0x1
            st.Value = ot.ValueRecord(); st.Value.XPlacement = -(n * adv) // 2
            lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0, [st], 1
            single[n] = add(lk)
        return single[n]
    below = [g for g in marks if any(g.startswith(p) for p in cfg.get("below", []))]
    subtables = []
    # (glyph before the mark, marks to move): marks right after a carrier are only moved if they are drawn below
    for back, inputs in ((not_carrier, movers), (carriers, below)):
      for j in range(cfg.get("marks_after", 3) + 1):
        for n in range(1, cfg.get("max", 12) + 1):
            st = ot.ChainContextPos(); st.Format = 3
            st.BacktrackGlyphCount, st.BacktrackCoverage = 1, [cov(back, order)]
            st.InputGlyphCount, st.InputCoverage = 1, [cov(inputs, order)]
            ahead = [cov(marks, order)] * j + [cov([tat], order)] * n + [cov(others, order)]
            st.LookAheadGlyphCount, st.LookAheadCoverage = len(ahead), ahead
            pr = ot.PosLookupRecord(); pr.SequenceIndex, pr.LookupListIndex = 0, single_for(n)
            st.PosLookupRecord, st.PosCount = [pr], 1
            subtables.append(st)
    lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0, subtables, len(subtables)
    chain_id = add(lk)
    mkmk = [fr for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == "mkmk"][0].Feature
    mkmk.LookupListIndex.append(chain_id)
    mkmk.LookupCount = len(mkmk.LookupListIndex)


def add_kern(f, gpos, order, cfg, add):
    """Set unjoined letters as close as print does (print_fit.py): a kern feature.

    The letter on the right moves left and its advance shrinks as much (its marks follow it).  Two lookups:
    pairs of letters, marks skipped; then exceptions, added to the pair, for the marks the two letters carry.
    cfg["kern"]        [right glyph, left glyph, value]
    cfg["kern_marks"]  [right glyph, its marks, left glyph, its marks, value to add]; 0 only shields a longer
                       sequence from the rule for a shorter one"""
    def value(v):
        r = ot.ValueRecord(); r.XPlacement = r.XAdvance = v
        return r

    st = ot.PairPos(); st.Format, st.ValueFormat1, st.ValueFormat2 = 1, 0x5, 0
    rows = collections.defaultdict(list)
    for a, b, v in cfg["kern"]:
        rows[a].append((b, v))
    st.Coverage, st.PairSet = cov(list(rows), order), []
    for a in st.Coverage.glyphs:
        ps = ot.PairSet(); ps.PairValueRecord = []
        for b, v in sorted(rows[a], key=lambda x: order.index(x[0])):
            r = ot.PairValueRecord(); r.SecondGlyph, r.Value1 = b, value(v)
            ps.PairValueRecord.append(r)
        ps.PairValueCount = len(ps.PairValueRecord)
        st.PairSet.append(ps)
    st.PairSetCount = len(st.PairSet)
    lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 2, 0x8, [st], 1   # 0x8: skip marks
    ids = [add(lk)]

    if cfg.get("kern_marks"):
        rows, single = collections.defaultdict(list), {}
        for a, ma, b, mb, v in cfg["kern_marks"]:
            rows[a].append((ma + [b] + mb, v))
        def single_for(v):
            if v not in single:
                sp = ot.SinglePos(); sp.Format, sp.ValueFormat, sp.Value = 1, 0x5, value(v)
                sp.Coverage = cov(list(rows), order)
                lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0, [sp], 1
                single[v] = add(lk)
            return single[v]
        st = ot.ChainContextPos(); st.Format = 1
        st.Coverage, st.ChainPosRuleSet = cov(list(rows), order), []
        for a in st.Coverage.glyphs:
            rs = ot.ChainPosRuleSet(); rs.ChainPosRule = []
            for seq, v in sorted(rows[a], key=lambda x: (-len(x[0]), x[0])):
                cr = ot.ChainPosRule()
                cr.BacktrackGlyphCount, cr.Backtrack, cr.InputGlyphCount, cr.Input = 0, [], 1, []
                cr.LookAheadGlyphCount, cr.LookAhead, cr.PosLookupRecord = len(seq), list(seq), []
                if v:
                    pr = ot.PosLookupRecord(); pr.SequenceIndex, pr.LookupListIndex = 0, single_for(v)
                    cr.PosLookupRecord.append(pr)
                cr.PosCount = len(cr.PosLookupRecord)
                rs.ChainPosRule.append(cr)
            rs.ChainPosRuleCount = len(rs.ChainPosRule)
            st.ChainPosRuleSet.append(rs)
        st.ChainPosRuleSetCount = len(st.ChainPosRuleSet)
        lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0, [st], 1
        ids.append(add(lk))

    fr = ot.FeatureRecord(); fr.FeatureTag = "kern"
    fr.Feature = ot.Feature(); fr.Feature.FeatureParams = None
    fr.Feature.LookupListIndex, fr.Feature.LookupCount = ids, len(ids)
    gpos.FeatureList.FeatureRecord.append(fr)
    gpos.FeatureList.FeatureCount = len(gpos.FeatureList.FeatureRecord)
    fi = len(gpos.FeatureList.FeatureRecord) - 1
    for sr in gpos.ScriptList.ScriptRecord:
        sr.Script.DefaultLangSys.FeatureIndex.append(fi)
        sr.Script.DefaultLangSys.FeatureCount = len(sr.Script.DefaultLangSys.FeatureIndex)


if __name__ == "__main__":
    import os
    rules = json.load(open(RULES))
    # Hand-made mark rules, kept apart because solve.py rewrites rules.json
    if os.path.exists(MANUAL_JSON):
        rules.setdefault("marks", []).extend(json.load(open(MANUAL_JSON)))
    if os.path.exists(PRINT_JSON):
        rules["print"] = json.load(open(PRINT_JSON))
    if os.path.exists(TATWEEL_JSON):
        rules["tatweel"] = json.load(open(TATWEEL_JSON))
    out = sys.argv[1] if len(sys.argv) > 1 else PATCHED
    build(rules).save(out)
    print("wrote", out)
