#include <string.h>

#include "../../../build/data.h"
#include "../../../build/text_info.h"
#include "../../../core/quran_core.h"
#include "console.h"
#include "hal.h"
#include "text_store.h"
#include "w25q.h"

_Static_assert(TEXT_LEN == QURAN_TEXT_LEN, "build/text.bin and build/data.h differ");

static int valid;

uint32_t crc32_update(uint32_t crc, const void *data, size_t n) {
    static const uint32_t tab[16] = {
        0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac,
        0x76dc4190, 0x6b6b51f4, 0x4db26158, 0x5005713c,
        0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c,
        0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c,
    };
    const uint8_t *p = data;
    crc = ~crc;
    while (n--) {
        crc ^= *p++;
        crc = (crc >> 4) ^ tab[crc & 15];
        crc = (crc >> 4) ^ tab[crc & 15];
    }
    return ~crc;
}

int text_store_check(void) {
    uint32_t h[3] = {0};
    if (w25q_size() != 0) w25q_read(0, h, sizeof h);
    valid = h[0] == TEXT_MAGIC && h[1] == TEXT_LEN && h[2] == TEXT_CRC32;
    return valid;
}

int text_store_ok(void) { return valid; }

// called by quran_read(), see core/quran_core.h
void quran_text_fetch(size_t offset, quran_chr_t *dst, size_t len) {
    if (!valid) console_abort("No text in the SPI flash. Upload it first (see README.md).");
    w25q_read(TEXT_FLASH_AT + (uint32_t) offset, dst, len);
}

static uint8_t chunk[W25Q_SECTOR];

uint32_t text_store_crc(void) {
    uint32_t crc = 0;
    for (size_t at = 0; at < TEXT_LEN; at += sizeof chunk) {
        size_t n = TEXT_LEN - at < sizeof chunk ? TEXT_LEN - at : sizeof chunk;
        w25q_read(TEXT_FLASH_AT + (uint32_t) at, chunk, n);
        crc = crc32_update(crc, chunk, n);
    }
    return crc;
}

// ---------- upload (tools/upload_text.py is the other side) ----------
//
// device: "READY\n"
// host:   magic, length, crc            (12 bytes)
// device: 'K', or 'X' and a message
// then, per 4096 bytes of text (the last one shorter):
// host:   the bytes and their CRC-32
// device: 'K' stored, 'R' send again (damaged on the way), or 'X' and a message
// device: 'D' after the whole text was read back and the header written

static int receive(void *dst, size_t n) {
    uint8_t *p = dst;
    for (size_t i = 0; i < n; ++i) {
        int c = hal_getc(3000);
        if (c < 0) return -1;
        p[i] = (uint8_t) c;
    }
    return 0;
}

static void fail(const char *why) {
    console_write("X");
    console_write(why);
    console_write("\n");
}

void text_store_load(void) {
    size_t size = w25q_size();
    if (size < TEXT_FLASH_AT + TEXT_LEN) {
        console_write("No SPI flash of at least 1 MB answers. Check the wiring.\n");
        return;
    }
    console_write("READY\n");

    uint32_t h[3];
    if (receive(h, sizeof h)) return fail("timeout");
    if (h[0] != TEXT_MAGIC) return fail("not a text upload");
    if (h[1] != TEXT_LEN || h[2] != TEXT_CRC32)
        return fail("text.bin and the firmware are from different builds");

    valid = 0;
    if (w25q_erase_sector(0)) return fail("erase failed"); // the old header
    console_write("K");

    hal_led(1);
    for (size_t at = 0; at < TEXT_LEN; ) {
        size_t   n = TEXT_LEN - at < sizeof chunk ? TEXT_LEN - at : sizeof chunk;
        uint32_t crc, addr = TEXT_FLASH_AT + (uint32_t) at;
        if (receive(chunk, n) || receive(&crc, sizeof crc)) { hal_led(0); return fail("timeout"); }
        if (crc32_update(0, chunk, n) != crc) { console_write("R"); continue; }
        if (w25q_erase_sector(addr) || w25q_program(addr, chunk, n)) {
            hal_led(0);
            return fail("write failed");
        }
        at += n;
        console_write("K");
    }
    hal_led(0);

    if (text_store_crc() != TEXT_CRC32) return fail("the flash does not read back correctly");
    h[0] = TEXT_MAGIC;
    h[1] = TEXT_LEN;
    h[2] = TEXT_CRC32;
    if (w25q_program(0, h, sizeof h) || !text_store_check()) return fail("header write failed");
    console_write("D");
}
