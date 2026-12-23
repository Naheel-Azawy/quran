#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "console.h"
#include "hal.h"

static jmp_buf back;
static bool    cancelled; // Ctrl-C: the rest of the command's output is dropped

void console_write(const char *s) {
    for (; *s; ++s) {
        if (*s == '\n') hal_putc('\r');
        hal_putc((uint8_t) *s);
    }
}

size_t console_utf8(wchar_t c, char out[4]) {
    uint32_t u = (uint32_t) c;
    if (u < 0x80) { out[0] = (char) u; return 1; }
    if (u < 0x800) {
        out[0] = (char) (0xc0 | u >> 6);
        out[1] = (char) (0x80 | (u & 0x3f));
        return 2;
    }
    if (u < 0x10000) {
        out[0] = (char) (0xe0 | u >> 12);
        out[1] = (char) (0x80 | (u >> 6 & 0x3f));
        out[2] = (char) (0x80 | (u & 0x3f));
        return 3;
    }
    out[0] = (char) (0xf0 | (u >> 18 & 7));
    out[1] = (char) (0x80 | (u >> 12 & 0x3f));
    out[2] = (char) (0x80 | (u >> 6 & 0x3f));
    out[3] = (char) (0x80 | (u & 0x3f));
    return 4;
}

// Decodes one character of s into *c; returns the bytes taken, 0 if invalid.
static size_t utf8_next(const char *s, wchar_t *c) {
    const uint8_t *p = (const uint8_t *) s;
    uint32_t u, min;
    size_t   n;
    if (p[0] < 0x80) { *c = p[0]; return 1; }
    if ((p[0] & 0xe0) == 0xc0)      { u = p[0] & 0x1f; n = 2; min = 0x80; }
    else if ((p[0] & 0xf0) == 0xe0) { u = p[0] & 0x0f; n = 3; min = 0x800; }
    else if ((p[0] & 0xf8) == 0xf0) { u = p[0] & 0x07; n = 4; min = 0x10000; }
    else return 0;
    for (size_t i = 1; i < n; ++i) {
        if ((p[i] & 0xc0) != 0x80) return 0;
        u = u << 6 | (p[i] & 0x3f);
    }
    if (u < min || u > 0x10ffff || (u >= 0xd800 && u <= 0xdfff)) return 0;
    *c = (wchar_t) u;
    return n;
}

size_t console_mbstowcs(wchar_t *out, const char *s, size_t n) {
    size_t len = 0;
    while (*s && (out == NULL || len < n)) {
        wchar_t c;
        size_t  k = utf8_next(s, &c);
        if (!k) return (size_t) -1;
        if (out) out[len] = c;
        ++len;
        s += k;
    }
    if (out && len < n) out[len] = L'\0';
    return len;
}

void console_putwchar(wchar_t c) {
    if (cancelled || hal_peek_interrupt()) {
        cancelled = true;
        return;
    }
    char   u[4];
    size_t n = console_utf8(c, u);
    if (c == L'\n') hal_putc('\r');
    for (size_t i = 0; i < n; ++i) hal_putc((uint8_t) u[i]);
}

// ---------- formatting: %d %s %S %ls %C %c %zu %x %% ----------

typedef struct {
    wchar_t *out;   // NULL: print to the console
    size_t   size;  // of out
    int      len;   // characters produced
} sink_t;

static void emit(sink_t *s, wchar_t c) {
    if (!s->out) console_putwchar(c);
    else if ((size_t) s->len + 1 < s->size) s->out[s->len] = c;
    ++s->len;
}

static void emit_uint(sink_t *s, uint32_t v, unsigned base) {
    char digits[11];
    int  n = 0;
    do { digits[n++] = "0123456789abcdef"[v % base]; v /= base; } while (v);
    while (n) emit(s, digits[--n]);
}

static void format(sink_t *s, const wchar_t *f, va_list ap) {
    for (; *f; ++f) {
        if (*f != L'%') { emit(s, *f); continue; }
        ++f;
        bool size_arg = false, wide = false;
        if (*f == L'z') { size_arg = true; ++f; }
        if (*f == L'l') { wide = true; ++f; }
        switch (*f) {
        case L'd': {
            int v = va_arg(ap, int);
            if (v < 0) emit(s, L'-');
            emit_uint(s, v < 0 ? 0u - (uint32_t) v : (uint32_t) v, 10);
            break;
        }
        case L'u':
        case L'x': {
            uint32_t v = size_arg ? (uint32_t) va_arg(ap, size_t) : va_arg(ap, unsigned);
            emit_uint(s, v, *f == L'u' ? 10 : 16);
            break;
        }
        case L'C': emit(s, (wchar_t) va_arg(ap, wint_t)); break;
        case L'c': emit(s, (wchar_t) va_arg(ap, int)); break;
        case L's':
        case L'S':
            if (wide || *f == L'S') {
                const wchar_t *w = va_arg(ap, const wchar_t *);
                while (*w) emit(s, *w++);
            } else {
                const char *a = va_arg(ap, const char *);
                while (*a) {
                    wchar_t c;
                    size_t  k = utf8_next(a, &c);
                    if (!k) { c = L'?'; k = 1; }
                    emit(s, c);
                    a += k;
                }
            }
            break;
        case L'%': emit(s, L'%'); break;
        default:   return; // nothing else is used
        }
    }
}

int console_vswprintf(wchar_t *out, size_t size, const wchar_t *fmt, va_list ap) {
    sink_t s = {out, size, 0};
    format(&s, fmt, ap);
    if (size) out[(size_t) s.len < size ? (size_t) s.len : size - 1] = L'\0';
    return (size_t) s.len < size ? s.len : -1;
}

int console_swprintf(wchar_t *out, size_t size, const wchar_t *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    int n = console_vswprintf(out, size, fmt, ap);
    va_end(ap);
    return n;
}

int console_wprintf(const wchar_t *fmt, ...) {
    sink_t  s = {NULL, 0, 0};
    va_list ap;
    va_start(ap, fmt);
    format(&s, fmt, ap);
    va_end(ap);
    return s.len;
}

// ---------- getopt, for flags without arguments ----------
//
// Like glibc's: options may come after operands, "--" ends them, and the
// operands are left at argv[console_optind...]. Set console_optind to 0 to
// start on a new command line.

int console_optind;

int console_getopt(int argc, char *const argv_const[], const char *opts) {
    static int at, operands_end, pos; // next word, end of the moved options, next letter
    char     **argv = (char **) argv_const;

    if (console_optind == 0) { at = 1; operands_end = 1; pos = 1; console_optind = 1; }

    for (;;) {
        if (at >= argc) break;
        char *a = argv[at];
        if (pos == 1) {
            if (a[0] != '-' || a[1] == '\0') { ++at; continue; } // an operand
        }
        int  end_of_options = pos == 1 && a[1] == '-' && a[2] == '\0';
        char c = end_of_options ? 0 : a[pos++];
        if (end_of_options || a[pos] == '\0') {
            // move the finished option word in front of the operands seen so far
            for (int i = at; i > operands_end; --i) argv[i] = argv[i - 1];
            argv[operands_end++] = a;
            ++at;
            pos = 1;
        }
        console_optind = operands_end;
        if (end_of_options) break;
        return (c != ':' && strchr(opts, c)) ? c : '?';
    }
    console_optind = operands_end;
    return -1;
}

unsigned console_seed(void) { return hal_entropy(); }

// ---------- running a command ----------

void console_exit(int code) {
    (void) code;
    longjmp(back, 1);
}

void console_abort(const char *message) {
    console_write(message);
    console_write("\n");
    longjmp(back, 1);
}

void console_run(int (*command)(int, char **), int argc, char **argv) {
    cancelled = false;
    console_optind = 0;
    if (setjmp(back) == 0) command(argc, argv);
    if (cancelled) {
        // take the Ctrl-C out of the input, or the prompt would see it again
        while (hal_peek_interrupt() && hal_getc(0) >= 0) {}
        console_write("^C\n");
    }
}
