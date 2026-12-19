# me_quran patch

`me_quran.woff2` in `clients/web/public/res/fonts/` is `inputs/me_quran.orig.ttf` plus extra GPOS rules, then slimmed by `slim.py`. The original
font stacks marks at fixed anchors and has no `kern` feature, so some mark combinations overlap and some
letter pairs are spaced widely.

License of the original (name table): "Typeface and data (c) 2005, Meor Ridzuan. Free for non commercial use.
Other use, contact meory@yahoo.com". The patched copy carries the same terms.

## Layout

    fonts/inputs/    me_quran.orig.ttf, the original, never edited
    fonts/rules/     rules.json (solve.py, solve2.py), kern.json (kern.py), manual.json (by hand)
    fonts/scripts/   the scripts below; paths.py says where everything is
    fonts/out/       generated, not committed: me_quran.patched.ttf

The scripts work from any directory.

## Rebuild

    pip install fonttools uharfbuzz numpy scipy pillow
    python3 scripts/kern.py 300        # narrower space before isolated ain     -> rules/kern.json (run before solve.py)
    rm rules/rules.json; python3 scripts/solve.py 10   # mark rules inside one letter cluster -> rules/rules.json (starts empty)
    python3 scripts/solve2.py 10       # marks of neighbouring letters          -> rules/rules.json (extended)
    python3 scripts/patch.py           # inputs/me_quran.orig.ttf + rules -> out/me_quran.patched.ttf
    python3 scripts/verify.py          # compare both fonts over the whole text
    python3 scripts/slim.py            # -> clients/web/public/res/fonts/me_quran.woff2 (needs: pip install brotli)

`solve.py` starts from an empty rules.json; `solve2.py` extends it. `rules/rules.json` and `rules/kern.json` are
committed, so `patch.py` alone reproduces the font.

## What the patch does

* **Mark rules** (`rules.json`): one `ChainContextPos` lookup, added to the `mkmk` feature after the
  existing lookups. Each rule matches a letter with its marks by glyph sequence and moves single marks with
  a `SinglePos` lookup. Marks of neighbouring letters must keep `MIN_GAP` (140 units) of clear space: a rule then also
  names the two neighbouring clusters as backtrack and lookahead, which a rule does not consume, so rules
  of neighbouring letters never block each other. Marks that touch are moved apart sideways, half each
  (up to 28 px of 8 units each); if that is not enough one of them also moves up. Moves are the smallest ones that clear the
  overlap, in 8 unit steps, and never put a mark further into its own letter.
* **Displaced marks**: HarfBuzz orders a sukun after a stop sign, and the font then stacks the sukun on top of
  the sign (y = 3345). The rule puts the sukun back where it sits alone and lowers the sign to its usual
  clearance above it (مَنْۜ, عِوَجَا, مَالِيَهْۜ).
* **Spacing** (`kern.json`, calibrated by `kern.py` on the measured ink distance: median 300 units, never closer than 100 units between a letter and the other letter or its marks): a `kern` feature. Right to left, the advance of the left letter sets the
  distance to its right neighbour, so the rule shortens the advance of isolated ain after a non-joining
  letter (backtrack = that letter, marks skipped). A PairPos with a value on the second glyph is not used:
  HarfBuzz would skip the second glyph as the first glyph of the next pair.

## Tools

* `cases.py`                  counts words per problem case before and after, picks examples (/tmp/cases.json)
* `audit.py FONT [OUT.json]`  mark overlaps, sign heights and pair gaps over `data/source/quran-uthmani.txt`
* `gaps.py FONT`              clearance of each stop sign over the ink beneath it
* `sheet.py FONT OUT.png WORD...`, `compare.py OUT.png WORD...`  render in Chrome (playwright)

## Not changed

* 2 places where marks of neighbouring letters are still closer than `MIN_GAP` (no overlap).
* Stop sign height: signs sit at a fixed height above short letters (for example ٱلْمُنكَرِۗ). This is the
  font's design; only the displaced cases above were changed.
* Other wide pairs (initial kaf before reh, zain or waw; some isolated forms). Isolated ain after dal and
  thal keeps a wider gap (about 530-650 units): closing it further would put ink within 100 units of the
  neighbour's marks.

## Digits and braces (glyphs.py)

`glyphs.py` runs at the end of `patch.build()` and edits outlines, not layout.

- U+0660..U+0669: the overline and underline contours are removed. Only contours with y between -100 and 900 are kept. The outlines and advances are then scaled by 1.6 (`DIGIT_SCALE`) about the baseline, giving digits about 1065 units tall against a 1523 unit alef.
- U+FD3E and U+FD3F: replaced by the ornate parentheses of Amiri Regular, scaled by 1523/695 (alef height ratio, about 2.19) with a 120 unit side bearing. The original glyphs were half-markers meant to surround a number. The new ones stand alone.
- Donor: Amiri by Khaled Hosny, SIL Open Font License 1.1. Path is read from `$BRACE_DONOR` (default: the fonts-hosny-amiri package path). Credit for the borrowed outlines belongs to that project.
- Not touched: `uni06DD` (end of ayah sign).
- Nothing in GSUB or GPOS references these glyphs, so no layout rule changed.

## Hand-made rules (manual.json, glyphs.split_yeh_meem)

`solve.py` rewrites `rules.json`, so rules made by hand live in `rules/manual.json` (same format, merged by `patch.py`).

بِأَيَّىٰمِ (14:5) was broken because the font ligates a medial alef maksura and a final meem into one glyph with no anchors. The dagger alef and the kasra both landed on that glyph at its origin: the alef beside the meem, the kasra hidden. `glyphs.split_yeh_meem` removes that ligature (this word is the only one in the text with the sequence), so the marks attach to their own letters. `manual.json` then lowers the alef by 140 units and moves it 120 to the right, to the gap that the tatweel form has.

## Size (slim.py)

The original is 460 KB and the patched font 508 KB. The shipped `me_quran.woff2` is about 40 KB.

- The Visual TrueType source tables (TSIV, TSIP, TSIS, TSID) are about 390 KB of the file. They are editor data, not used for rendering.
- The font is subset to the characters of `data/source/*.txt` and `data/curated/*.txt`, the non-ASCII characters in the UI sources (`clients/web/src/**/*.js`, `public/*.html`, `public/res/*.svg`), the ten Arabic-Indic digits, the ornate braces, U+06DD, U+06DE and the joiners. Glyphs reached through GSUB are kept by closure and every layout feature is kept.
- Glyph names are dropped, and the output is woff2.
- Check: 45,303 distinct words of the text files plus digit and brace samples shape identically in the patched and the slim font (glyph outlines, advances and offsets compared with HarfBuzz).
- Limit: a character that is in none of those sources is no longer in the font. Add it to `EXTRA` in `slim.py` and rebuild.

## Dagger alef beside the letter (glyphs.add_spaced_alefs)

فَٱدَّٰرَٰٔۡتُمۡ (2:72) is the only word of the text with a dagger alef followed by a hamza above (U+0670, U+0654). Stacked above the reh, the two marks collide in every font tried. Printed mushafs draw the alef as a letter: a half-height alef after the reh that carries the hamza and the sukun, and a dagger alef standing after the doubled dal.

`add_spaced_alefs` adds two spacing glyphs, `uni0670.mid` (outline of `arabicalef`, 884 units high, advance 500) and `uni0670.tall` (outline of `uni0670`, 750 units high, advance 330), and a GSUB chain rule in `calt` that swaps U+0670 for them:

- `uni0670.mid`: when a non-joining letter (alef, dal, thal, reh, zain, waw, isolated or final form) carries a hamza above, optionally a short vowel and a sukun, and then the dagger alef. HarfBuzz orders these marks as hamza, vowel, sukun, dagger alef, so the alef comes last and is placed to the left of the letter, with room of its own. The hamza, the sukun and a vowel keep their anchors over the letter, so GPOS rules (`MID_MOVES`) carry them across to the alef; the vowel travels with the hamza (mark attachment) and is moved back.
- `uni0670.tall`: only for the dal of 2:72 (dal, shadda, fatha, dagger alef, followed by reh and hamza).

Measured against the reference screenshot (about 63 font units per pixel): alef heights, positions and the gap to the neighbouring letters were taken from it. Only the 2:72 word was tested: of the 21,186 distinct words, this is the only one whose shaping differs from the build without this step. The rules for other base letters, vowels and the sukun are generated but never fire in the text.

## Harakat over stretched letters (patch.add_tatweel_centering)

When a letter is stretched with tatweel (justified lines), the letter and the tatweels after it form one run. The tashkeel stays on the letter, so the stretch has nothing above it and the marks crowd the letter's right end. The fix is to centre the marks over the whole run.

`add_tatweel_centering` adds one GPOS lookup (type 8, chain context format 3, appended to `mkmk`) configured by `rules/tatweel.json`. A mark that is followed by up to `marks_after` further marks, then N tatweels (1 to `max`), then a glyph that is neither a mark nor a tatweel, is shifted left by N × 501 / 2 units (half the tatweels' width).

- The glyph after the tatweels must be a letter. Source text already has tatweel followed by marks or small letters (رَحْمَـٰنِ and 2,152 other words); these never match and are unchanged. `not_letters` lists spacing glyphs that stand for small marks (`glyph519`, the 06E5 + 0653 form of لِيَسُـۥٓـُٔوا۟).
- A mark placed on the shadda by mark-to-mark attachment already moves with it, so a mark that directly follows one of the `carriers` (the shadda) is not moved again, except the kasra and kasratan (`below`), which are anchored to the letter.
- Checks (corpus words, N = 1 and 3, tatweel inserted after every allowed letter): all 35,018 marks measured sit at exactly −N × 501 / 2 relative to the build without the rule. Words with no inserted tatweel shape identically (all corpus words, and all source words with 1 to 3 extra tatweels at their existing tatweel). Not measured: N from 4 to 12 (same rule, one subtable per N), ink-centre positions of marks that are wider than the letter.
- The marks are centred in advance units, so the centre is exact for any N. The C printer cannot do this in a terminal (cells), see `core/quran_printer.c` (`tatweel_before_marks`).
