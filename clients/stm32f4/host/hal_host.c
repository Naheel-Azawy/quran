// The board on a PC: UART on stdin/stdout (or a pseudo-terminal with --pty),
// the SPI flash emulated in memory and kept in the file named by QURAN_FLASH.
#define _GNU_SOURCE
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#include "hal.h"

#define FLASH_SIZE (8u << 20)

static uint8_t     flash[FLASH_SIZE];
static const char *flash_file;
static int         in_fd = 0, out_fd = 1, pty;
static uint8_t     out[4096];
static size_t      out_len;

static void out_flush(void) {
    for (size_t at = 0; at < out_len; ) {
        ssize_t n = write(out_fd, out + at, out_len - at);
        if (n <= 0) exit(1);
        at += (size_t) n;
    }
    out_len = 0;
}

static void on_term(int sig) { (void) sig; exit(0); }

static void save(void) {
    out_flush();
    if (!flash_file) return;
    FILE *f = fopen(flash_file, "wb");
    if (f) { fwrite(flash, 1, sizeof flash, f); fclose(f); }
}

void hal_init(void) {
    memset(flash, 0xff, sizeof flash);
    flash_file = getenv("QURAN_FLASH");
    FILE *f = flash_file ? fopen(flash_file, "rb") : NULL;
    if (f) { if (fread(flash, 1, sizeof flash, f) == 0) {} fclose(f); }
    atexit(save);
    signal(SIGTERM, on_term);
    if (pty) {
        in_fd = out_fd = posix_openpt(O_RDWR | O_NOCTTY);
        if (in_fd < 0 || grantpt(in_fd) || unlockpt(in_fd)) exit(1);
        // hold the other end open, raw, so clients can come and go
        int s = open(ptsname(in_fd), O_RDWR | O_NOCTTY);
        struct termios t;
        tcgetattr(s, &t);
        cfmakeraw(&t);
        tcsetattr(s, TCSANOW, &t);
        fprintf(stderr, "serial port: %s\n", ptsname(in_fd));
    }
}

__attribute__((constructor)) static void options(int argc, char **argv) {
    pty = argc > 1 && strcmp(argv[1], "--pty") == 0;
}

void hal_putc(uint8_t c) {
    out[out_len++] = c;
    if (out_len == sizeof out) out_flush();
}

int hal_getc(uint32_t ms) {
    out_flush();
    struct pollfd p = {.fd = in_fd, .events = POLLIN};
    if (poll(&p, 1, (int) ms) <= 0) return -1;
    uint8_t c;
    if (read(in_fd, &c, 1) != 1) exit(0); // end of input
    return c;
}

int hal_peek_interrupt(void) { return 0; }

uint32_t hal_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t) (t.tv_sec * 1000 + t.tv_nsec / 1000000);
}

uint32_t hal_entropy(void) { return hal_ms(); }
void     hal_led(int on)   { (void) on; }
void     hal_spi_miso_pb4(void) {}
size_t   hal_stack_used(void) { return 0; }
size_t   hal_heap_used(void)  { return 0; }

// ---------- the flash chip ----------

static uint8_t  op;
static int      n_in, write_enabled;
static uint32_t addr;

void hal_spi_select(int selected) {
    if (selected) { n_in = 0; return; }
    if (op == 0x20 && n_in == 4 && write_enabled) {
        memset(flash + (addr & ~4095u), 0xff, 4096);
        write_enabled = 0;
    }
    if (op == 0x02) write_enabled = 0;
}

void hal_spi_transfer(const uint8_t *tx, uint8_t *rx, size_t n) {
    for (size_t i = 0; i < n; ++i) {
        uint8_t in = tx ? tx[i] : 0xff, back = 0xff;
        if (n_in == 0) {
            op = in;
            addr = 0;
            if (op == 0x06) write_enabled = 1;
        } else if (op == 0x9f) {
            static const uint8_t id[3] = {0xef, 0x40, 0x17};
            back = id[(n_in - 1) % 3];
        } else if (op == 0x05) {
            back = 0; // never busy
        } else if ((op == 0x03 || op == 0x02 || op == 0x20) && n_in <= 3) {
            addr = (addr << 8 | in) % FLASH_SIZE;
        } else if (op == 0x03) {
            back = flash[addr];
            addr = (addr + 1) % FLASH_SIZE;
        } else if (op == 0x02 && write_enabled) {
            flash[addr] &= in; // programming only clears bits
            addr = (addr & ~255u) | ((addr + 1) & 255u); // wraps in the page
        }
        ++n_in;
        if (rx) rx[i] = back;
    }
}
