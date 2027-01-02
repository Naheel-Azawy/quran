// Search that does not depend on how the text is spelled.
//
// The Uthmani text and modern Arabic write many words differently, and people
// type both, with or without marks. Reducing both sides to one simplified
// spelling cannot work: ملـٰٓئكة has to be found as ملائكة and as ملئكة. So the
// text and the target are both read as a list of units, letters that say how
// they may be read, and the two lists are matched. The spelling rules:
//
//   text                  typed                  rule
//   مَـٰلِك                  مالك، ملك              the small alef is an optional alef
//   ٱلصَّلَوٰة، مَوْلَىٰنَا      الصلاة، الصلوة         و or ى under a small alef is itself or an alef
//   إِبْرَٰهِـۧم، دَاوُۥد         إبراهيم، داوود          small ي و ن are optional letters; the و and ي after
//                                                a pronoun (لَهُۥ) are not letters
//   أُو۟لَـٰٓئِك، لَأَا۟ذْبَحَن    ألئك، لأذبحن            a letter under a small circle is optional
//   ءَامَنُوا، قُرْءَان         آمنوا، امنوا، قرآن      آ is a hamza and an alef; so is a bare ا
//   مَسْـُٔول، ٱلْأَرْض         مسؤول، الارض           any seat fits any hamza, but أ is not إ; a bare
//                                                ا و ي also finds a hamza on that seat
//   ٱلَّيْل، ٱلَّـٰتِى           الليل، اللاتي          a doubled ل after ٱ may be typed as two (not in
//                                                ٱلَّذِى and ٱلَّتِى, which nobody spells so)
//   يَـٰٓأَيُّهَا              يا أيها                a space may follow يا and ها
//   فِى، عَلَىٰ              في، على                ى finds every last ى of the text; ي does not find
//                                                one that is read as an alef (إلي is not إلى)
//   رَءَا، طَغَا، لَدَا        رأى، طغى، لدى          a last ى for an alef in these
//   يُحْىِ                   يحيي                   a last ى with a kasra may be typed as two
//   جَآءُو، سَعَوْ            جاءوا، سعوا            the silent alef of the plural, where it is left out
//   وَسْـَٔل، لْـَٔيْكَة        واسأل، الأيكة          likewise the alef before a vowelless س or ل
//   مُتَّكَـًۭٔا              متكأ                   the alef of a tanween after a hamza is optional
//   رَحْمَتَ، رَحْمَةً          رحمة، رحمه             ة finds a last ت, a last ه finds ة
//   بَصْۜطَة                 بسطة                   ص under a small س is either
//
// What the person did type counts: a vowel, a shadda or a hamza in the target has
// to agree with the text. Only when that finds nothing is it relaxed, see
// quran_search().

#include "quran_core.h"

enum {
    OPT   = 1 << 0, // may be left out
    ALEF  = 1 << 1, // و or ى that can also be read as an alef; an alef that is now spelled ى
    FINAL = 1 << 2, // last letter of its word
    MADDA = 1 << 3, // the alef of an آ, or one under a madda sign
    FULL  = 1 << 4, // the hamza of an آ
    SEEN  = 1 << 5, // ص under a small س
    WASL  = 1 << 6, // ٱ
    DOTS  = 1 << 7, // ي, not ى
};

#define VOWEL  0x07 // 1 to 7: the marks from U+064B, 7 for the sukun
#define SHADDA 0x08

typedef struct {
    uint16_t pos;   // where it is written: index in the text it was read from
    uint16_t ch;
    uint8_t  flags;
    uint8_t  marks; // VOWEL and SHADDA
} unit_t;

// What is read: an aya, or the target
typedef struct {
    const quran_chr_t *enc;
    const wchar_t     *raw;
    size_t             len;
} source_t;

static uint32_t char_at(const source_t *s, size_t i) {
    return s->enc ? (uint32_t) QURAN_TXT_DEC(s->enc[i]) : (uint32_t) s->raw[i];
}

static bool is_hamza(uint32_t c) {
    return c >= 0x0621 && c <= 0x0626 && c != 0x0622;
}

static bool is_mark(uint32_t c) { // written over, under or between letters
    return quran_is_tashkeel((wchar_t) c) || c == 0x06E5 || c == 0x06E6 || c == 0x0640;
}

static bool ends_word(const source_t *s, size_t i) { // nothing but marks after i
    for (++i; i < s->len; ++i) {
        uint32_t c = char_at(s, i);
        if (c == ' ' || c == 0x00A0) return true;
        if (c == 0x0654 || c == 0x06E7 || c == 0x06E8 || !is_mark(c)) return false;
    }
    return true;
}

typedef struct {
    unit_t *u;
    size_t  n, max;
} units_t;

static unit_t *add(units_t *l, size_t pos, uint32_t ch, int flags) {
    if (l->n >= l->max) return NULL;
    unit_t *u = &l->u[l->n++];
    u->pos   = (uint16_t) pos;
    u->ch    = (uint16_t) ch;
    u->flags = (uint8_t) flags;
    u->marks = 0;
    return u;
}

// ٱلَّيْل: the doubled ل once more. next is the index of what follows it.
static void add_second_lam(units_t *l, size_t word, const source_t *s, size_t next) {
    if (l->n < word + 2) return;
    const unit_t *lam = &l->u[l->n - 1];
    if (lam->ch != 0x0644 || !(lam->marks & SHADDA) || (lam->flags & OPT) || !(lam[-1].flags & WASL)) return;
    uint32_t c = char_at(s, next);
    if (c == 0x0644) return;
    if ((c == 0x0630 || c == 0x062A) && next + 1 < s->len && char_at(s, next + 1) == 0x0650) return; // ٱلَّذِى، ٱلَّتِى
    uint8_t  m   = lam->marks;
    uint16_t pos = lam->pos;
    unit_t  *u   = add(l, pos, 0x0644, OPT);
    if (u) u->marks = m;
}

// Letters the text leaves out at the end of a word
static void end_word(units_t *l, size_t word) {
    if (l->n < word + 2) return;
    unit_t *last = &l->u[l->n - 1], *before = last - 1;
    bool silent = false;
    if (last->ch == 0x064A && !(last->flags & OPT)) {
        if (!last->marks && (before->marks & VOWEL) == 4) {
            last->flags |= ALEF;                                   // عَلَى ٱللَّه
        } else if ((last->marks & VOWEL) == 6 && (before->marks & VOWEL) == 7) {
            last = add(l, last->pos, 0x064A, OPT);                 // يُحْىِ
        }
    } else if (last->ch == 0x0648 && l->n >= word + 3) {
        uint8_t v = last->marks;
        silent = v == 0 || (v == 7 && before->ch != 0x0644);       // جَآءُو، سَعَوْ, but not وَلَوْ
    } else if (last->ch == 0x0627 && before->ch == 0x0621 && (before->marks & VOWEL) == 1 &&
               l->n >= word + 3 && (before[-1].marks & VOWEL) == 4) {
        last->flags |= OPT;                                        // مُتَّكَـًۭٔا
    } else if (last->ch == 0x0627 && (before->ch == 0x0621 ||
               (l->n >= word + 3 && ((before->ch == 0x063A && before[-1].ch == 0x0637) ||
                                     (before->ch == 0x062F && before[-1].ch == 0x0644))))) {
        last->flags |= ALEF;                                       // رَءَا، طَغَا، لَدَا
    }
    if (silent) last = add(l, last->pos, 0x0627, OPT);
    if (last) last->flags |= FINAL;
}

// Reads s into out. Returns how many units it wrote, at most max.
static size_t read_units(const source_t *s, unit_t *out, size_t max) {
    units_t  l     = { out, 0, max };
    size_t   word  = 0;     // first unit of the current word
    uint8_t  held  = 0;     // marks after a tatweel: a hamza may follow and own them
    bool     after_tatweel = false;
    bool     space = false; // a space may be typed before the next letter

    for (size_t i = 0; i < s->len; ++i) {
        uint32_t c    = char_at(s, i);
        uint32_t prev = i ? char_at(s, i - 1) : 0;
        unit_t  *last = l.n > word ? &out[l.n - 1] : NULL;

        // ---- marks: they change the unit before them ----
        if (c >= 0x0621 && c <= 0x063A) goto letter; // most of the text
        if (c >= 0x064B && c <= 0x0652) {
            uint8_t m = c == 0x0651 ? SHADDA : c == 0x0652 ? 7 : (uint8_t) (c - 0x064A);
            uint8_t *to = after_tatweel ? &held : last ? &last->marks : NULL;
            if (to) *to = m == SHADDA ? (*to | SHADDA) : (uint8_t) ((*to & SHADDA) | m);
            continue;
        }
        if (c == 0x0640) { after_tatweel = true; held = 0; continue; }
        if (c == 0x0670) { // small alef
            if (last && (prev == 0x0648 || prev == 0x0649)) {
                last->flags |= ALEF;
            } else {
                add_second_lam(&l, word, s, i);
                last = l.n > word ? &out[l.n - 1] : NULL;
                size_t in = l.n - word;
                uint32_t after = 0; // هَـٰٓأَنتُم, but not هَـٰذَا
                for (size_t k = i + 1; k < s->len && is_mark(after = char_at(s, k)); ++k) {}
                space = (in == 1 && (last->ch == 0x064A || (last->ch == 0x0647 && after == 0x0623))) ||
                    (in == 2 && (out[word].ch == 0x0648 || out[word].ch == 0x0641) && last->ch == 0x064A);
                add(&l, i, 0x0627, OPT);
            }
            after_tatweel = false;
            continue;
        }
        if (c == 0x0653) {
            if (last && last->ch == 0x0627) last->flags |= MADDA;
            continue;
        }
        if (c == 0x0654 || c == 0x0655) { // hamza as a mark
            if (last && prev == 0x0627)                         last->ch = c == 0x0654 ? 0x0623 : 0x0625;
            else if (last && prev == 0x0648)                    last->ch = 0x0624;
            else if (last && (prev == 0x064A || prev == 0x0649)) last->ch = 0x0626;
            else {
                if (space) { add(&l, i, ' ', OPT); word = l.n; space = false; }
                unit_t *u = add(&l, i, 0x0621, 0);
                if (u && after_tatweel) u->marks = held;
            }
            after_tatweel = false;
            continue;
        }
        if (c == 0x06DF || c == 0x06E0) { if (last) last->flags |= OPT; continue; }
        if ((c == 0x06DC || c == 0x06E3) && last && last->ch == 0x0635) { last->flags |= SEEN; continue; }
        if (c == 0x06E5) { if (!ends_word(s, i)) add(&l, i, 0x0648, OPT); continue; }
        if (c == 0x06E6) { // with a vowel of its own it is a letter anywhere: ءَاتَىٰنِۦَ
            if ((i + 1 < s->len && char_at(s, i + 1) == 0x064E) || !ends_word(s, i) || (last && last->ch == 0x064A)) add(&l, i, 0x064A, OPT);
            continue;
        }
        if (c == 0x06E7) { add(&l, i, 0x064A, OPT); after_tatweel = false; continue; }
        if (c == 0x06E8) { add(&l, i, 0x0646, OPT); after_tatweel = false; continue; }
        if (quran_is_tashkeel((wchar_t) c)) continue;

        // ---- not part of any word ----
        if (c == 0x06E9 || c == 0x06DE || (c >= 0x200B && c <= 0x200F) || c == 0xFD3E || c == 0xFD3F ||
            c == 0x060C || c == 0x061B || c == 0x061F || c == '.' || c == ',' || c == '"' || c == '\'' ||
            c == '!' || c == '?' || c == ':' || c == 0x00AB || c == 0x00BB) continue;

letter:
        after_tatweel = false;

        if (c == ' ' || c == 0x00A0 || c == '\t' || c == '\n') {
            if (l.n == 0 || out[l.n - 1].ch != ' ') {
                if (l.n) out[l.n - 1].flags |= FINAL;
                end_word(&l, word);
                add(&l, i, ' ', 0);
            }
            word  = l.n;
            space = false;
            continue;
        }
        if (space) { add(&l, i, ' ', OPT); word = l.n; space = false; }
        add_second_lam(&l, word, s, i);
        size_t in = l.n - word;
        if (i + 2 < s->len && char_at(s, i + 1) == 0x0652 && char_at(s, i + 2) == 0x0640 &&
            ((c == 0x0644 && in == 0) || (c == 0x0633 && in == 1 && (out[word].ch == 0x0648 || out[word].ch == 0x0641)))) {
            add(&l, i, 0x0627, OPT); // لْـَٔيْكَة، وَسْـَٔل
        }

        // three words that are written so once
        uint32_t c1 = i + 1 < s->len ? char_at(s, i + 1) : 0, c2 = i + 2 < s->len ? char_at(s, i + 2) : 0;
        last = l.n > word ? &out[l.n - 1] : NULL;
        if (c == 0x062A && in == 1 && last->ch == 0x0644 && (last->marks & VOWEL) == 4 && (c1 == 0x0651 || c2 == 0x0651)) {
            add(&l, i, 0x0627, OPT);  // لَتَّخَذْتَ: لاتخذت
        } else if (c == 0x0628 && in == 1 && last->ch == 0x064A && c1 == 0x0652 && c2 == 0x0646 &&
                   i + 4 < s->len && char_at(s, i + 4) == 0x0624) {
            add(&l, i, 0x0627, OPT);  // يَبْنَؤُمَّ: يا ابن أم
            add(&l, i, ' ', OPT);
            word = l.n;
            add(&l, i, 0x0627, OPT);
        } else if (c == 0x0624 && in >= 2 && last->ch == 0x0646 && last[-1].ch == 0x0628 && (last[-1].marks & VOWEL) == 7) {
            add(&l, i, ' ', OPT);
            word = l.n;
        } else if (c == 0x0644 && in >= 1 && last->ch == 0x0623 && (c1 == 0x0651 || c2 == 0x0651) &&
                   i + 3 < s->len && char_at(s, i + 3) == 0x0648) {
            add(&l, i, 0x0646, OPT);  // وَأَلَّوِ: وأن لو
            add(&l, i, ' ', OPT);
            word = l.n;
        }

        // ---- letters ----
        switch (c) {
        case 0x0622: // آ
            add(&l, i, 0x0621, FULL);
            add(&l, i, 0x0627, MADDA);
            break;
        case 0x0671: add(&l, i, 0x0627, WASL); break;
        case 0x064A: add(&l, i, 0x064A, DOTS); break;
        case 0x0649: case 0x06CC: add(&l, i, 0x064A, 0); break;     // ى and the Persian ی
        case 0x06A9: add(&l, i, 0x0643, 0); break;                  // ک
        case 0x06C1: case 0x06D5: add(&l, i, 0x0647, 0); break;     // ہ ە
        default:     add(&l, i, c, 0);
        }
    }
    if (l.n) out[l.n - 1].flags |= FINAL;
    end_word(&l, word);
    return l.n;
}

// How strictly the target is taken. quran_search() uses the first level that
// finds anything.
enum {
    AS_TYPED, // typed marks and hamzas must agree with the text
    NO_MARKS, // the marks need not
    LOOSE,    // nor the hamzas: any of them for any other, or for ا و ي
    LOOSEST,  // a hamza or a space can also be missing on either side
    LEVELS
};

static bool marks_agree(const unit_t *q, const unit_t *t) {
    if ((q->marks & VOWEL) && (t->marks & VOWEL) && (q->marks & VOWEL) != (t->marks & VOWEL)) return false;
    return !(q->marks & SHADDA) || (t->marks & SHADDA);
}

// Whether the typed unit q can stand for the unit t of the text
static bool letters_agree(const unit_t *q, const unit_t *t, bool q_last, int level) {
    uint32_t a = q->ch, b = t->ch;
    bool plain = !(q->flags & (OPT | MADDA | WASL)); // typed as a normal letter

    if (is_hamza(a) && is_hamza(b)) {
        if (level >= LOOSE) return true;
        if (q->flags & FULL) a = 0x0623;
        return !(a == 0x0623 && b == 0x0625) && !(a == 0x0625 && b == 0x0623);
    }
    if (a == b) {
        bool as_alef = b == 0x064A && (t->flags & FINAL) && (t->flags & ALEF);
        return !(as_alef && (q->flags & DOTS)) || level >= LOOSE;
    }
    switch (a) {
    case 0x0627: // ا
        if ((t->flags & ALEF) && (!(t->flags & FINAL) || level >= LOOSE)) return true;
        if (plain && (b == 0x0623 || b == 0x0625)) return true;
        break;
    case 0x0648: // و
        if (b == 0x0624) return true;
        if ((q->flags & ALEF) && b == 0x0627) return true;
        break;
    case 0x064A: // ي
        if (b == 0x0626) return true;
        if ((q->flags & ALEF) && b == 0x0627) return true;
        if ((q->flags & FINAL) && (t->flags & FINAL) && b == 0x0627 && (level >= LOOSE || (t->flags & ALEF))) return true;
        break;
    case 0x0629: // ة
        if (b == 0x062A && (t->flags & FINAL) && !(t[-1].flags & OPT)) return true; // not جَنَّـٰت for جنة
        break;
    case 0x0647: // ه
        if (b == 0x0629 && (q_last || (q->flags & FINAL))) return true;
        break;
    case 0x0633: // س
        if (t->flags & SEEN) return true;
        break;
    }
    if (level < LOOSE) return false;
    if (is_hamza(a)) {
        return b == 0x0627 || (a == 0x0624 && b == 0x0648) || (a == 0x0626 && b == 0x064A);
    }
    if (is_hamza(b)) return a == 0x0627 || a == 0x0648 || a == 0x064A;
    return a == 0x0629 && b == 0x0647;
}

#define QUERY_MAX 256

// Whether a word can end before t: what is left of it may be left out
static bool word_may_end(const unit_t *t, const unit_t *t_end) {
    for (; t < t_end && t->ch != ' '; ++t) {
        if (!(t->flags & OPT)) return false;
    }
    return true;
}

// Matches the n typed units q against the text from t, using t itself. Returns the
// unit after the last one used, or NULL.
//
// at[k] holds the numbers of typed units that can be used up on reaching the
// k-th next unit of the text. They are followed forward, all at once, so the
// time does not grow with the ways to read a word.
static const unit_t *match(const unit_t *q, size_t n, const unit_t *t, const unit_t *t_end,
                           bool whole_end, int level) {
    static bool rows[3][QUERY_MAX + 1];
    bool  *at[3] = { rows[0], rows[1], rows[2] };
    size_t lo = 0, hi = 0; // where at[0] to at[2] can be set
    const unit_t *found = NULL, *first = t;

    at[0][0] = true;
    for (;; ++t) {
        bool alive = false;
        for (size_t i = lo; i <= hi && !found; ++i) {
            if (!at[0][i]) continue;
            if (i == n) {
                if (!whole_end || word_may_end(t, t_end)) found = t;
                continue;
            }
            const unit_t *u = &q[i];
            bool loose = level == LOOSEST;
            if ((u->flags & OPT) || (loose && (is_hamza(u->ch) || u->ch == ' '))) {
                at[0][i + 1] = true;
                if (i + 1 > hi) hi = i + 1;
            }
            if (t == t_end) continue;
            if (letters_agree(u, t, i + 1 == n, level) && (level != AS_TYPED || marks_agree(u, t))) {
                at[1][i + 1] = alive = true;
            }
            // a bare ا for the hamza and the alef of ءا
            if (u->ch == 0x0627 && !(u->flags & (OPT | MADDA | WASL)) && t + 1 < t_end &&
                is_hamza(t->ch) && t->ch != 0x0625 && t[1].ch == 0x0627) {
                at[2][i + 1] = alive = true;
            }
            // جآء, which is how some software stores جَآء: only the alef is there
            if ((u->flags & FULL) && t->ch == 0x0627 && (t->flags & MADDA)) {
                at[0][i + 1] = true;
                if (i + 1 > hi) hi = i + 1;
            }
            if (t != first && ((t->flags & OPT) || (loose && (is_hamza(t->ch) || t->ch == ' ')))) {
                at[1][i] = alive = true;
            }
        }
        for (size_t i = lo; i <= hi; ++i) {
            at[0][i] = false;
            alive = alive || at[1][i];
        }
        if (hi < n) ++hi;
        alive = alive || at[1][hi];
        for (size_t i = lo; !alive && i <= hi; ++i) alive = at[2][i];
        if (found || !alive || t == t_end) break;
        bool *used = at[0]; at[0] = at[1]; at[1] = at[2]; at[2] = used;
        while (lo < hi && !at[0][lo] && !at[1][lo]) ++lo;
    }
    for (size_t i = lo; i <= hi; ++i) at[0][i] = at[1][i] = at[2][i] = false;
    return found;
}

typedef void (*onmatch_t)(int i, quran_loc_t loc, int start, int end, void *user);

static int search_level(const unit_t *q, size_t qn, bool whole_start, bool whole_end, int level,
                        void *user, onmatch_t onmatch) {
    static unit_t units[QURAN_AYA_MAX_LEN + 1]; // not on the stack: too large for a small target
    int matches = 0;

    for (int s = 0; s < QURAN_SURAS; ++s) {
        for (int a = 0; a < quran.sura_ayas[s]; ++a) {
            quran_chr_t *txt;
            source_t     src = { NULL, NULL, quran_read(s, a, &txt) };
            src.enc = txt;
            const unit_t *end = units + read_units(&src, units, sizeof units / sizeof *units);

            for (const unit_t *t = units; t < end; ) {
                const unit_t *r = NULL;
                if (level < LOOSE && !(q->flags & (OPT | FULL)) && !letters_agree(q, t, qn == 1, level) &&
                    !(q->ch == 0x0627 && is_hamza(t->ch))) { ++t; continue; } // most of the text
                if (!whole_start || t == units || t[-1].ch == ' ') r = match(q, qn, t, end, whole_end, level);
                if (r == NULL || r == t) { ++t; continue; }
                ++matches;
                if (onmatch) onmatch(matches, QURAN_LOC(s, a), t->pos, r[-1].pos, user);
                t = r; // matches do not overlap
            }
        }
    }
    return matches;
}

// The text as it is stored, character by character
static int search_exact(const wchar_t *target, void *user, onmatch_t onmatch) {
    size_t n = wcslen(target);
    int matches = 0;
    if (n == 0) return 0;
    for (int s = 0; s < QURAN_SURAS; ++s) {
        for (int a = 0; a < quran.sura_ayas[s]; ++a) {
            quran_chr_t *txt;
            size_t len = quran_read(s, a, &txt);
            for (size_t i = 0; i + n <= len; ) {
                size_t k = 0;
                while (k < n && (wchar_t) QURAN_TXT_DEC(txt[i + k]) == target[k]) ++k;
                if (k < n) { ++i; continue; }
                ++matches;
                if (onmatch) onmatch(matches, QURAN_LOC(s, a), (int) i, (int) (i + n - 1), user);
                i += n;
            }
        }
    }
    return matches;
}

int quran_search(const wchar_t *target, bool simple, void *user, onmatch_t onmatch) {
    if (!simple) return search_exact(target, user, onmatch);

    unit_t   q[QUERY_MAX];
    source_t src = { NULL, target, wcslen(target) };
    size_t n = read_units(&src, q, QUERY_MAX), from = 0; // of a longer target, the start

    // a space typed at either end means the word starts or ends there
    bool whole_start = n && q[0].ch == ' ';
    if (whole_start) ++from;
    bool whole_end = n > from && n < QUERY_MAX && q[n - 1].ch == ' ';
    if (whole_end) --n;
    if (n <= from) return 0;

    bool required = false, marked = false;
    for (size_t i = from; i < n; ++i) {
        if (!(q[i].flags & OPT)) required = true;
        if (q[i].marks) marked = true;
    }
    if (!required) return 0;

    for (int level = AS_TYPED; level < LEVELS; ++level) {
        if (level == NO_MARKS && !marked) continue;
        int matches = search_level(q + from, n - from, whole_start, whole_end, level, user, onmatch);
        if (matches) return matches;
    }
    return 0;
}

// ---------- results as arrays ----------

typedef struct {
    quran_loc_t   *locs;
    quran_match_t *out;
    int            max, n, last;
} collect_t;

static void collect_loc(int i, quran_loc_t loc, int start, int end, void *user) {
    collect_t *c = user;
    (void) i; (void) start; (void) end;
    if ((int) loc == c->last) return; // an aya that matches twice is one result
    c->last = loc;
    if (c->locs) c->locs[c->n] = loc;
    ++c->n;
}

int quran_search_locs(quran_loc_t *locs, const wchar_t *target, bool simple) {
    collect_t c = { locs, NULL, 0, 0, -1 };
    quran_search(target, simple, &c, collect_loc);
    return c.n;
}

static void collect_match(int i, quran_loc_t loc, int start, int end, void *user) {
    collect_t *c = user;
    (void) i;
    if (c->n < c->max) {
        // whole letters: from the one a mark belongs to, up to the last mark
        quran_chr_t *txt;
        size_t len = quran_read(QURAN_SURA(loc), QURAN_AYA(loc), &txt);
        while (start > 0 && quran_is_tashkeel((wchar_t) QURAN_TXT_DEC(txt[start]))) --start;
        ++end;
        while ((size_t) end < len) {
            wchar_t ch = (wchar_t) QURAN_TXT_DEC(txt[end]);
            if (ch >= 0x06D6 && ch <= 0x06DC) break; // a stop sign is not part of the word
            if (!quran_is_tashkeel(ch) && ch != 0x06E5 && ch != 0x06E6) break;
            ++end;
        }
        c->out[c->n].loc   = loc;
        c->out[c->n].start = (uint16_t) start;
        c->out[c->n].end   = (uint16_t) end;
    }
    ++c->n;
}

int quran_search_matches(quran_match_t *out, int max, const wchar_t *target, bool simple) {
    collect_t c = { NULL, out, out ? max : 0, 0, -1 };
    quran_search(target, simple, &c, collect_match);
    return c.n;
}
