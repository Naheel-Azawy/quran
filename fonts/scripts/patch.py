"""Build the patched me_quran.ttf from me_quran.orig.ttf and rules.json.

rules.json:
  {"marks": [{"ctx": [glyph names, logical order, base first], "moves": {"<index in ctx>": [dx, dy]},
              "back": [glyphs of the cluster before, logical order], "ahead": [glyphs of the cluster after]}],
   "kern":  {"first": [glyph names], "second": [glyph names], "value": -n}}   (optional)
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
    rules["marks"] = list(rules.get("marks", [])) + glyphs.add_spaced_alefs(f)
    order = f.getGlyphOrder()
    gpos = f["GPOS"].table
    lookups = gpos.LookupList.Lookup
    marks = sorted({g for g, c in f["GDEF"].table.GlyphClassDef.classDefs.items() if c == 3}, key=order.index)
    new_lookup_ids = []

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
        st = ot.ChainContextPos()
        st.Format = 1
        firsts = sorted(bysecond, key=order.index)
        st.Coverage = cov(firsts, order)
        st.ChainPosRuleSet = []
        for g in sorted(set(firsts), key=order.index):
            rs = ot.ChainPosRuleSet()
            rs.ChainPosRule = []
            def size(r):
                return len(r["ctx"]) + len(r.get("back", [])) + len(r.get("ahead", []))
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
        lk = ot.Lookup()
        lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0, [st], 1
        chain_id = add(lk)
        mkmk = [fr for fr in gpos.FeatureList.FeatureRecord if fr.FeatureTag == "mkmk"][0].Feature
        # single lookups are only called from the chain rule, so only the chain lookup is listed
        mkmk.LookupListIndex.append(chain_id)
        mkmk.LookupCount = len(mkmk.LookupListIndex)

    kern = rules.get("kern")
    if kern and kern.get("pairs"):
        add_kern(f, gpos, order, kern, add)
    glyphs.apply(f)
    return f


def add_kern(f, gpos, order, kern, add):
    """Narrow the gap in front of a letter when it follows a given letter.

    In a right-to-left run the advance of the letter on the left sets the distance to the letter on its
    right.  A PairPos with a value for the second glyph would also swallow that glyph as a first glyph of the
    next pair, so the rule is a chain context instead: backtrack = the preceding (right-hand) letter,
    input = the letter whose advance shrinks, applied through a SinglePos XAdvance lookup."""
    by_second = collections.defaultdict(list)
    for a, b, v in kern["pairs"]:
        by_second[b].append((a, v))
    single = {}
    def single_for(v):
        if v not in single:
            st = ot.SinglePos(); st.Format = 1
            st.Coverage = cov(list(by_second), order)
            st.ValueFormat = 0x4
            st.Value = ot.ValueRecord(); st.Value.XAdvance = v
            lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 1, 0x8, [st], 1
            single[v] = add(lk)
        return single[v]
    st = ot.ChainContextPos(); st.Format = 1
    st.Coverage = cov(list(by_second), order)
    st.ChainPosRuleSet = []
    for second in sorted(by_second, key=order.index):
        rs = ot.ChainPosRuleSet(); rs.ChainPosRule = []
        for first, v in by_second[second]:
            cr = ot.ChainPosRule()
            cr.BacktrackGlyphCount, cr.Backtrack = 1, [first]
            cr.InputGlyphCount, cr.Input = 1, []
            cr.LookAheadGlyphCount, cr.LookAhead = 0, []
            pr = ot.PosLookupRecord(); pr.SequenceIndex, pr.LookupListIndex = 0, single_for(v)
            cr.PosLookupRecord, cr.PosCount = [pr], 1
            rs.ChainPosRule.append(cr)
        rs.ChainPosRuleCount = len(rs.ChainPosRule)
        st.ChainPosRuleSet.append(rs)
    st.ChainPosRuleSetCount = len(st.ChainPosRuleSet)
    lk = ot.Lookup(); lk.LookupType, lk.LookupFlag, lk.SubTable, lk.SubTableCount = 8, 0x8, [st], 1  # 0x8: skip marks
    lid = add(lk)
    fr = ot.FeatureRecord(); fr.FeatureTag = "kern"
    fr.Feature = ot.Feature(); fr.Feature.FeatureParams = None
    fr.Feature.LookupListIndex = [lid]; fr.Feature.LookupCount = 1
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
    if os.path.exists(KERN_JSON):
        rules["kern"] = json.load(open(KERN_JSON))
    out = sys.argv[1] if len(sys.argv) > 1 else PATCHED
    build(rules).save(out)
    print("wrote", out)
