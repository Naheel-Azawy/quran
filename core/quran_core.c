#include "quran_core.h"

bool quran_is_tashkeel(wchar_t c) {
    return
        (c >= 0x0610 && c <= 0x061A) ||
        (c >= 0x064B && c <= 0x065F) ||
        (c == 0x0670)                ||
        (c >= 0x06D6 && c <= 0x06DC) ||
        (c >= 0x06DF && c <= 0x06E8) ||
        (c >= 0x06EA && c <= 0x06ED) ||
        (c >= 0x08D4 && c <= 0x08E1) ||
        (c >= 0x08D4 && c <= 0x08ED) ||
        (c >= 0x08E3 && c <= 0x08FF);
}

bool quran_is_stop_sign(wchar_t c) {
    return
        (c >= 0x06D6 && c <= 0x06DC) ||
        c == 0x06E5 || c == 0x06E6;
}

wchar_t quran_simplify_char(wchar_t c) {
    switch (c) {
    case L'۩': c =    0; break;
    case L'ٱ': c = L'ا'; break;
    case L'أ': c = L'ا'; break;
    case L'إ': c = L'ا'; break;
    /* case L'ء': c = L'ا'; break; */
    /* case L'ئ': c = L'ي'; break; */
    /* case L'ؤ': c = L'و'; break; */
    }
    if (quran_is_tashkeel(c)) return 0;
    return c;
}

size_t quran_read(int sura, int aya, quran_chr_t **out) {
    size_t start_s = (sura          == 0) ? 0 : quran.endings_s[sura - 1];
    size_t start_a = (start_s + aya == 0) ? 0 : quran.endings_a[start_s + aya - 1];
    size_t end_a   = quran.endings_a[start_s + aya];
#ifdef QURAN_TEXT_EXTERNAL
    // The aya is copied into one buffer: *out is good until a call for a
    // different aya. (quran_search's callback reads the aya it was given,
    // which leaves the buffer as it is.)
    if (out != NULL) {
        static quran_chr_t buf[QURAN_AYA_MAX_LEN];
        static size_t      held = (size_t) -1;
        if (held != start_a) {
            quran_text_fetch(start_a, buf, end_a - start_a);
            held = start_a;
        }
        *out = buf;
    }
#else
    if (out != NULL) *out = quran.text + start_a;
#endif
    return end_a - start_a;
}

size_t quran_read_wchar(int sura, int aya, wchar_t *out, size_t len_max, bool simple) {
    quran_chr_t *txt;
    size_t       len;
    size_t       len_written = 0;
    wchar_t      c;
    len = quran_read(sura, aya, &txt);
    for (size_t i = 0; i < len; ++i) {
        c = (wchar_t) QURAN_TXT_DEC(txt[i]);
        if (simple) c = quran_simplify_char(c);
        if (!c) continue;
        if (out) out[len_written] = c;
        ++len_written;
        if (len_written >= len_max) {
            break;
        }
    }
    return len_written;
}

int quran_page_of(quran_loc_t loc) {
    // quran.pages is sorted, so look for the last page starting at or
    // before loc
    int lo = 0, hi = QURAN_PAGES - 1, found = -1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (loc >= quran.pages[mid]) {
            found = mid;
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    return found;
}

int quran_juzu_of(quran_loc_t loc) {
    for (int j = 29; j >= 0; --j) {
        if (loc >= quran.juzus[j]) {
            return j;
        }
    }
    return -1;
}

size_t quran_index(quran_index_entry_t *out, size_t max) {
    // Suras and juzus are each already sorted by position, so merging the
    // two lists gives the combined order without sorting.
    size_t n = 0;
    int    s = 0, j = 0;

    while (s < QURAN_SURAS || j < QURAN_JUZUS) {
        quran_index_entry_t e;
        bool take_juzu = j < QURAN_JUZUS &&
            (s >= QURAN_SURAS || quran.juzus[j] <= QURAN_LOC(s, 0));
        if (take_juzu) {
            e.kind   = QURAN_INDEX_JUZU;
            e.number = (uint16_t) j;
            e.loc    = quran.juzus[j];
            ++j;
        } else {
            e.kind   = QURAN_INDEX_SURA;
            e.number = (uint16_t) s;
            e.loc    = QURAN_LOC(s, 0);
            ++s;
        }
        e.page = (uint16_t) quran_page_of(e.loc);
        if (out != NULL && n < max) out[n] = e;
        ++n;
    }
    return n;
}

int quran_sura_ayas(int sura) {
    if (sura < 0 || sura >= QURAN_SURAS) return 0;
    return quran.sura_ayas[sura];
}

size_t quran_sura_name(int sura, wchar_t *out, size_t len) {
    if (sura < 0 || sura >= QURAN_SURAS) return 0;
    const wchar_t *name = quran.sura_names[sura];
    size_t n = wcslen(name);
    if (out == NULL) return n;
    if (len == 0) return 0;
    if (n >= len) n = len - 1;
    wmemcpy(out, name, n);
    out[n] = L'\0';
    return n;
}

size_t quran_sura_title(int sura, wchar_t *out, size_t len) {
    if (sura < 0 || sura >= QURAN_SURAS) return 0;
    const wchar_t *word = quran.sura_word;
    const wchar_t *name = quran.sura_names_vocal[sura];
    size_t wn = wcslen(word);
    size_t nn = wcslen(name);
    if (out == NULL) return wn + 1 + nn;
    if (len == 0) return 0;
    size_t n = 0;
    for (size_t i = 0; i < wn && n + 1 < len; ++i) out[n++] = word[i];
    if (n + 1 < len) out[n++] = L' ';
    for (size_t i = 0; i < nn && n + 1 < len; ++i) out[n++] = name[i];
    out[n] = L'\0';
    return n;
}

int quran_aya_page(int sura, int aya) {
    if (sura < 0 || sura >= QURAN_SURAS) return -1;
    if (aya  < 0 || aya  >= quran.sura_ayas[sura]) return -1;
    return quran_page_of(QURAN_LOC(sura, aya));
}

int quran_page_first_loc(int page) {
    if (page < 0 || page >= QURAN_PAGES) return -1;
    return quran.pages[page];
}

int quran_page_header_sura(int page) {
    if (page < 0 || page >= QURAN_PAGES) return -1;
    return quran.page_header_sura[page];
}

int quran_page_header_juzu(int page) {
    if (page < 0 || page >= QURAN_PAGES) return -1;
    return quran.page_header_juzu[page];
}

// The character at index i of an aya's text as the search sees it: the
// character itself, or its base letter with simple=true. 0 means it takes no
// part in the search (a mark, with simple=true).
static wchar_t search_chr(const quran_chr_t *txt, size_t i, bool simple) {
    wchar_t c = (wchar_t) QURAN_TXT_DEC(txt[i]);
    return simple ? quran_simplify_char(c) : c;
}

int quran_search(wchar_t *target, bool simple, void *user,
                 void (*onmatch)(int i, quran_loc_t loc, int start, int end, void *user)) {
    size_t target_len = wcslen(target);
    int    matches    = 0;
    if (target_len == 0) return 0;

    // One aya at a time, so a match never spans two ayas and start/end always
    // index into the aya that is reported. target is looked for left to right,
    // trying every start position, reading the aya's text in place (no copy,
    // no allocation). Matches do not overlap: after one, the search resumes
    // after its last character.
    size_t       len;
    quran_chr_t *txt;

    for (int s = 0; s < QURAN_SURAS; ++s) {
        for (int a = 0; a < quran.sura_ayas[s]; ++a) {
            len = quran_read(s, a, &txt);

            for (size_t start = 0; start < len; ++start) {
                if (search_chr(txt, start, simple) != target[0]) continue;

                size_t matched = 1; // characters of target matched so far
                size_t last    = start;
                for (size_t i = start + 1; i < len && matched < target_len; ++i) {
                    wchar_t c = search_chr(txt, i, simple);
                    if (!c) continue;            // takes no part: skip it
                    if (c != target[matched]) break;
                    ++matched;
                    last = i;
                }
                if (matched < target_len) continue;

                ++matches;
                if (onmatch != NULL) {
                    onmatch(matches, QURAN_LOC(s, a), (int) start, (int) last, user);
                }
                start = last; // resume after the match (the loop adds one)
            }
        }
    }

    return matches;
}

struct match_res {
    int count;
    quran_loc_t *locs;
};

void quran_search_locs_onmatch(int _, quran_loc_t loc, int start, int end, void *user) {
    (void) start; // TODO: consider adding
    (void) end;
    struct match_res *res = (struct match_res *) user;
    if (res->locs == NULL) return;
    res->locs[res->count++] = loc;
}

int quran_search_locs(quran_loc_t *locs, wchar_t *target, bool simple) {
    struct match_res r = {0, locs};
    return quran_search(target, simple, (void *) &r,
                        quran_search_locs_onmatch);
}

int quran_sajda_span(int sura, int aya, int *first, int *last) {
    for (int i = 0; i < QURAN_SAJDA_LINES; ++i) {
        if (quran.sajda_lines[i].loc != QURAN_LOC(sura, aya)) continue;
        if (first) *first = quran.sajda_lines[i].first;
        if (last)  *last  = quran.sajda_lines[i].last;
        return 1;
    }
    return 0;
}
