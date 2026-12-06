#include <stdlib.h>
#include <string.h>

#include "about.h"

// Appends n bytes of s to the buffer *p (current end *len), replacing
// "{version}" on the way.
static void put(char *buf, size_t *len, const char *s, size_t n, const char *version) {
    static const char tag[] = "{version}";
    for (size_t i = 0; i < n; ) {
        if (n - i >= sizeof tag - 1 && memcmp(s + i, tag, sizeof tag - 1) == 0) {
            size_t vl = strlen(version);
            memcpy(buf + *len, version, vl);
            *len += vl;
            i += sizeof tag - 1;
        } else {
            buf[(*len)++] = s[i++];
        }
    }
}

wchar_t *about_text(const char *version) {
    const char *src = quran_about_en;
    size_t cap = strlen(src) * 2 + 256, len = 0;
    char *out = malloc(cap);
    bool in_para = false;   // a paragraph is being collected on the current output line
    bool blank_last = true; // the last output line is blank (or nothing yet)
    if (!out) return NULL;

    for (const char *p = src; *p; ) {
        const char *e = strchr(p, '\n');
        size_t n = e ? (size_t) (e - p) : strlen(p);
        const char *next = e ? e + 1 : p + n;

        if (n > 0 && p[0] == '#') {
            // comment
        } else if (n == 0) {
            if (in_para) { out[len++] = '\n'; in_para = false; }
            if (!blank_last) { out[len++] = '\n'; blank_last = true; }
        } else if (n >= 2 && p[0] == '=' && p[1] == ' ') {
            if (in_para) { out[len++] = '\n'; in_para = false; }
            if (!blank_last) { out[len++] = '\n'; }
            out[len++] = '\x01';
            put(out, &len, p + 2, n - 2, version);
            out[len++] = '\n';
            out[len++] = '\n';
            blank_last = true;
        } else if (n >= 2 && p[0] == ' ' && p[1] == ' ') {
            if (in_para) { out[len++] = '\n'; in_para = false; }
            put(out, &len, p, n, version);
            out[len++] = '\n';
            blank_last = false;
        } else {
            if (in_para) out[len++] = ' ';
            put(out, &len, p, n, version);
            in_para = true;
            blank_last = false;
        }
        p = next;
        if (len + 512 > cap) { cap *= 2; out = realloc(out, cap); if (!out) return NULL; }
    }
    if (in_para) out[len++] = '\n';
    out[len] = '\0';

    size_t wn = mbstowcs(NULL, out, 0);
    wchar_t *w = NULL;
    if (wn != (size_t) -1 && (w = malloc((wn + 1) * sizeof *w)) != NULL)
        mbstowcs(w, out, wn + 1);
    free(out);
    return w;
}
