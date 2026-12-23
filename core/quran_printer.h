#ifndef QURAN_PRINTER_H_
#define QURAN_PRINTER_H_

#include <stdio.h>

#include "quran_core.h"

QURAN_API void   quran_printer_init(void);

QURAN_API size_t swprint_page(wchar_t *buf, int page, bool simple, bool just);

// Per-line justification plan for a front end that measures text itself;
// see quran_printer.c. Fills *frac (share of the page width, 0 = leave the
// line alone) and the tatweel insertion indices, and returns how many.
QURAN_API int    quran_line_plan(int page, int line, const wchar_t *text,
                                 float *frac, int *slots, int max_slots);
size_t fwprint_page(FILE *f, int page, bool simple, bool just);

// The pages [*p_start, *p_end) that swprint_sura() and fwprint_sura() print,
// for a front end that goes through them one at a time.
void quran_sura_pages(int sura, int *p_start, int *p_end);
size_t swprint_sura(wchar_t *out, int sura, bool simple, bool just);
size_t fwprint_sura(FILE *f, int sura, bool simple, bool just);
size_t wprint_index(wchar_t *out, size_t size);
size_t fwprint_index(FILE *f);
size_t fwprint_all(const char *dir, bool simple, bool just);

#endif // QURAN_PRINTER_H_
