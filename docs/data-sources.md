# Data sources

## data/source (third-party)

| File | What | Origin |
|---|---|---|
| `quran-uthmani.txt` | text with vowel marks, one aya per line (`sura\|aya\|text`) | Tanzil Project, tanzil.net, Uthmani text |
| `quran-simple-clean.txt` | text without vowel marks, same layout | Tanzil Project, simple-clean variant |
| `quran-data.xml` | suras, juzs, hizbs, manzils, rukus, pages and sajdas as sura and aya starts | Tanzil Project metadata (`license="cc-by"` in the file) |

The text files carry Tanzil's copyright notice at the end. Its terms require
the source (Tanzil Project) to be named, a link to tanzil.net, and the notice
to be kept in files derived from the text. Read the notice in the file before
redistributing.

Changes made to a source file are listed here, so the file can be compared
with a fresh download:

- `quran-data.xml`: the start of juz 4 is `3:92`, was `3:93`. Page 62 of the
  printed Madinah Mushaf begins at 3:92 and prints juz 4 in its header. Tanzil
  and Wikipedia list 3:93.

## about/ (the about text)

`about/about.en.txt` and `about/about.ar.txt` hold the about page: version,
GPL notice, Tanzil's notices, links to the sources of tafsir and audio, and
other credits. They are plain text, edited by hand; the format is described
in a comment at the top of each. One source for every client: the web build
copies them to `build/web/about/` (and so into the Android assets), and
`build-tools/gen-about.js` embeds the English one in the command line program, where
`quran -A` prints the English one and the terminal reader shows it with `a`.
`{version}` is replaced by `VERSION` in the Makefile.

The two Tanzil notices in those files are copies of the copyright blocks at
the end of `quran-uthmani.txt` and `quran-simple-clean.txt`. If a text file
is updated, update the notice with it.

## data/curated (kept by hand)

Each file begins with a header that says where its lines come from and how
sure they are.

| File | What | Evidence |
|---|---|---|
| `page-headers.txt` | sura and juz named in the top header of the pages where they differ from the first aya | read off scans of the 1441 print by eye, not a published table |
| `sajda-words.txt` | words over which the printed Mushaf draws the sajda line | printed Mushaf |
| `sura-names-vocalized.txt` | sura names with vowel marks | English Wikipedia, "List of chapters in the Quran" (CC BY-SA 4.0); sura 17 supplied by the maintainer and flagged in the file |
| `line_breaks_per_page.txt` | cumulative word count at the end of each line of each page, read by `gen-c.js` into the line-break table | its origin is not recorded in the file |

`data/quran-sample.json` shows the shape of `build/quran.json`. Nothing reads it.

## Fonts

`fonts/inputs/me_quran.orig.ttf` is "Typeface and data (c) 2005, Meor Ridzuan.
Free for non commercial use." The ornate braces in the shipped font are
outlines from Amiri (SIL Open Font License 1.1). See `fonts/README.md`.
