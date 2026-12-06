#ifndef ABOUT_H_
#define ABOUT_H_

#include <stdbool.h>
#include <wchar.h>

// The English about text of about/about.en.txt, embedded by
// build-tools/gen-about.js. Format: see the comment at the top of that file.
extern const char quran_about_en[];

// The text as wide characters, comments dropped, {version} replaced. One
// '\n' ends each display paragraph (the lines of a source paragraph are
// joined), an empty line is a blank line, a heading starts with ABOUT_HEADING
// and preformatted lines keep their leading spaces. Returns malloc'd memory,
// or NULL. Needs a UTF-8 locale to be set.
#define ABOUT_HEADING L'\x01'
wchar_t *about_text(const char *version);

#endif // ABOUT_H_
