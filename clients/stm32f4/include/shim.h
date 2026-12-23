// Included first by the sources shared with the tty client and the core, so
// their terminal I/O goes to the UART without any change to them: the libc
// names they use are redirected to src/console.c. The real headers come first,
// so their declarations are not touched by the macros.
#ifndef SHIM_H_
#define SHIM_H_

#include <getopt.h>
#include <locale.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <wchar.h>

#include "console.h"

#undef putwchar
#define putwchar(c)   console_putwchar(c)
#define wprintf       console_wprintf
#define swprintf      console_swprintf
#define vswprintf     console_vswprintf
#define mbstowcs      console_mbstowcs
#define setlocale(c, l) console_setlocale() // everything here is UTF-8
#define getopt        console_getopt
#define optind        console_optind
#define exit(code)    console_exit(code)
#define time(t)       console_seed()

#endif // SHIM_H_
