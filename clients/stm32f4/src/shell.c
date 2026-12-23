// The prompt: line editing, splitting into words, and the commands that only
// exist on the device. Everything else is the tty client's own main().
#include <string.h>

#include "../../../build/version.h"
#include "../../../build/text_info.h"
#include "console.h"
#include "hal.h"
#include "text_store.h"
#include "w25q.h"

int quran_main(int argc, char **argv); // clients/tty/main.c, renamed

#define LINE_MAX_BYTES 512
#define ARGS_MAX       16
#define PROMPT         "quran> "

static int read_line(char *line, size_t size) {
    static int after_cr;
    size_t n = 0;
    for (;;) {
        int c = hal_getc(1000);
        if (c < 0) continue;
        int skip_lf = after_cr && c == '\n';
        after_cr = c == '\r';
        if (skip_lf) continue;

        if (c == '\r' || c == '\n') {
            console_write("\n");
            line[n] = '\0';
            return 1;
        }
        if (c == 3) { // Ctrl-C
            console_write("^C\n");
            return 0;
        }
        if (c == 8 || c == 127) { // backspace: one character, not one byte
            if (n == 0) continue;
            while (n > 0 && (line[n - 1] & 0xc0) == 0x80) --n;
            if (n > 0) --n;
            // redraw: the terminal may have joined or reordered the Arabic
            line[n] = '\0';
            console_write("\r\x1b[K" PROMPT);
            console_write(line);
            continue;
        }
        if (c == 21) { // Ctrl-U
            n = 0;
            console_write("\r\x1b[K" PROMPT);
            continue;
        }
        if (c == 27) { // drop an escape sequence (arrow keys and such)
            c = hal_getc(20);
            if (c == '[' || c == 'O')
                do c = hal_getc(20); while (c >= 0 && c < 0x40);
            continue;
        }
        if (c < 32 || n + 1 >= size) continue;
        line[n++] = (char) c;
        hal_putc((uint8_t) c);
    }
}

// Splits line in place into words; ' and " group, as in a shell.
static int split(char *line, char **argv, int max) {
    int   argc = 0;
    char *r = line, *w = line;
    while (argc < max) {
        while (*r == ' ') ++r;
        if (!*r) break;
        argv[argc++] = w;
        char quote = 0;
        for (; *r && (quote || *r != ' '); ++r) {
            if (quote) {
                if (*r == quote) quote = 0; else *w++ = *r;
            } else if (*r == '"' || *r == '\'') {
                quote = *r;
            } else {
                *w++ = *r;
            }
        }
        if (*r) ++r;
        *w++ = '\0';
    }
    return argc;
}

static void info(void) {
    console_wprintf(L"Quran %s\n", QURAN_VERSION);
    console_wprintf(L"SPI flash  id %x, %zu KB\n", w25q_id(), w25q_size() / 1024);
    console_wprintf(L"Text       %zu bytes, expected CRC-32 %x, ", (size_t) TEXT_LEN, TEXT_CRC32);
    if (!text_store_check()) {
        console_write("not uploaded\n");
    } else {
        uint32_t t = hal_ms();
        uint32_t crc = text_store_crc();
        console_write(crc == TEXT_CRC32 ? "verified" : "DAMAGED, upload it again");
        console_wprintf(L" (read in %u ms)\n", hal_ms() - t);
    }
    console_wprintf(L"RAM        stack peak %zu B, heap %zu B\n", hal_stack_used(), hal_heap_used());
}

static int run(int argc, char **argv) {
    static char name[] = "quran";
    int first = strcmp(argv[0], name) == 0; // "quran -p 5" and "-p 5" are the same
    if (argc - first == 1) {
        const char *cmd = argv[first];
        if (strcmp(cmd, "info") == 0) { info(); return 0; }
        if (strcmp(cmd, "load") == 0) { text_store_load(); return 0; }
        if (strcmp(cmd, "help") == 0) argv[first] = "-h";
    }
    char *args[ARGS_MAX + 2];
    int   n = 0;
    args[n++] = name;
    for (int i = first; i < argc; ++i) args[n++] = argv[i];
    args[n] = NULL;

    return quran_main(n, args);
}

int main(void) {
    hal_init();
    w25q_init();
    if (w25q_size() == 0) hal_spi_miso_pb4(); // BlackPill V2.0 wiring
    text_store_check();

    console_write("\nQuran " QURAN_VERSION ". Type -h for the commands");
    console_write(text_store_ok() ? ".\n" : ".\nNo text in the SPI flash yet (see README.md).\n");

    for (;;) {
        static char line[LINE_MAX_BYTES];
        char       *argv[ARGS_MAX];
        console_write(PROMPT);
        if (!read_line(line, sizeof line)) continue;
        int argc = split(line, argv, ARGS_MAX);
        if (argc > 0) console_run(run, argc, argv);
    }
}
