#ifndef QURAN_CORE_H_
#define QURAN_CORE_H_

#include <stdbool.h>
#include <wchar.h>

#include "quran_defs.h"
#include "../build/lut.h"
#include "../build/data.h"

bool quran_is_tashkeel(wchar_t c);
bool quran_is_stop_sign(wchar_t c);
wchar_t quran_simplify_char(wchar_t c);

#ifdef QURAN_TEXT_EXTERNAL
// Provided by the client: copies len encoded characters of the text, starting
// at index offset, to dst.
void quran_text_fetch(size_t offset, quran_chr_t *dst, size_t len);
#endif

QURAN_API size_t quran_read(int sura, int aya, quran_chr_t **out);
QURAN_API size_t quran_read_wchar(int sura, int aya, wchar_t *out, size_t len_max, bool simple);

int quran_juzu_of(quran_loc_t loc);
int quran_page_of(quran_loc_t loc);

// ---------- index (suras and juzus, in page order) ----------
//
// One source for every front end: the CLI's -i and the web UI's index list
// both read it, so neither has to re-derive it from rendered pages.

#define QURAN_INDEX_SURA 0
#define QURAN_INDEX_JUZU 1

// Fixed layout (4 x uint16, 8 bytes, no padding) so JavaScript can read an
// array of these straight out of wasm memory through a Uint16Array.
typedef struct {
    uint16_t kind;   // QURAN_INDEX_SURA or QURAN_INDEX_JUZU
    uint16_t number; // zero-based sura or juzu number
    uint16_t page;   // zero-based page where it starts
    uint16_t loc;    // QURAN_LOC of its first aya
} quran_index_entry_t;

// Writes the index to out, ordered by position in the text and therefore by
// page. A juzu that starts at the same aya as a sura comes first. At most
// max entries are written, but the return value is always the full number of
// entries, so quran_index(NULL, 0) sizes the buffer.
QURAN_API size_t quran_index(quran_index_entry_t *out, size_t max);

// Number of ayas in a sura, or 0 if sura is out of range.
QURAN_API int quran_sura_ayas(int sura);

// Copies the sura's name to out as a terminated string of at most len - 1
// characters and returns its length. With out == NULL it only returns the
// full length. Returns 0 if sura is out of range.
QURAN_API size_t quran_sura_name(int sura, wchar_t *out, size_t len);

// Like quran_sura_name, but the title with vowel marks, "sura" included
// (the word, a space, the vocalized name). Meant for headers; the plain name
// is what search matches.
QURAN_API size_t quran_sura_title(int sura, wchar_t *out, size_t len);

// Page (zero-based) an aya starts on; ayas never span pages in this text.
// -1 if sura/aya is out of range.
QURAN_API int quran_aya_page(int sura, int aya);

// QURAN_LOC of the first aya on a page, or -1 if page is out of range.
QURAN_API int quran_page_first_loc(int page);

// The sura and the juzu (zero-based) the top header of a page names, as the
// printed Mushaf does: the one with most of the page, which is not always the
// one of the first aya (data/curated/page-headers.txt). -1 if page is out of range.
QURAN_API int quran_page_header_sura(int page);
QURAN_API int quran_page_header_juzu(int page);

// For an aya the printed Mushaf draws a sajda line over (not always the aya
// that ends with the ۩ sign), returns 1 and sets *first and *last to the words
// (from 0, as printed; the ۩ sign is not a word) the line covers; 0 for any
// other aya. Either pointer may be NULL.
QURAN_API int quran_sajda_span(int sura, int aya, int *first, int *last);

// ---------- search (quran_search.c) ----------
//
// Finds target within single ayas: a match never spans two, and matches do not
// overlap. With simple == true the target may be typed in the Uthmani or the modern
// spelling, with or without marks (the rules are at the top of quran_search.c).
// The marks and hamzas that were typed must agree with the text. If nothing is found
// the marks are ignored, then the form of the hamzas, then missing hamzas and spaces. A space at either end of
// target asks for the start or the end of a word. With simple == false the
// characters of the text must be the same.
//
// onmatch gets the match number from 1, the aya, and the indices in its text of
// the first and the last letter matched (a letter can be a mark, like the
// small alef). Returns the number of matches; an empty target matches nothing.
int quran_search(const wchar_t *target, bool simple, void *user,
                 void (*onmatch)(int i, quran_loc_t loc, int start, int end, void *user));

// The ayas that match, each once. locs may be NULL to only count them.
QURAN_API int quran_search_locs(quran_loc_t *locs, const wchar_t *target, bool simple);

// Fixed layout (3 x uint16) so JavaScript can read an array of these.
typedef struct {
    uint16_t loc;        // QURAN_LOC of the aya
    uint16_t start, end; // characters start to end - 1 of its text, marks included
} quran_match_t;

// Every match, in order. Writes at most max (out may be NULL) and returns how many there are.
QURAN_API int quran_search_matches(quran_match_t *out, int max, const wchar_t *target, bool simple);

#endif // QURAN_CORE_H_
