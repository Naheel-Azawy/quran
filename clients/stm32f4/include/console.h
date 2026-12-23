// UART console: UTF-8 output and the few libc functions the shared code needs.
// newlib's own wide-character stdio is large and depends on a locale.
#ifndef CONSOLE_H_
#define CONSOLE_H_

#include <setjmp.h>
#include <stdarg.h>
#include <stddef.h>
#include <wchar.h>

void console_write(const char *s);      // as it is, "\n" sent as CR LF
void console_putwchar(wchar_t c);       // UTF-8; dropped after Ctrl-C
int  console_wprintf(const wchar_t *fmt, ...);
int  console_swprintf(wchar_t *out, size_t size, const wchar_t *fmt, ...);
int  console_vswprintf(wchar_t *out, size_t size, const wchar_t *fmt, va_list ap);
size_t console_mbstowcs(wchar_t *out, const char *s, size_t n);
size_t console_utf8(wchar_t c, char out[4]);

extern int console_optind;
int console_getopt(int argc, char *const argv[], const char *opts);
unsigned console_seed(void);
static inline char *console_setlocale(void) { static char name[] = "C.UTF-8"; return name; }

// A command ends early through these; both jump back to console_run().
__attribute__((noreturn)) void console_exit(int code);
__attribute__((noreturn)) void console_abort(const char *message);
void console_run(int (*command)(int, char **), int argc, char **argv);

#endif // CONSOLE_H_
