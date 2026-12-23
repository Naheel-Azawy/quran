// The Quran text in the SPI flash.
//
//   0x0000  header: magic, length, CRC-32 of the text (each 4 bytes, little endian)
//   0x1000  the text, one byte per character (build/text.bin)
//
// The header is written last, so an interrupted upload leaves no valid text.
#ifndef TEXT_STORE_H_
#define TEXT_STORE_H_

#include <stddef.h>
#include <stdint.h>

#define TEXT_MAGIC     0x54585451u // "QTXT"
#define TEXT_FLASH_AT  4096u

int      text_store_check(void);  // reads the header; non-zero if the text matches the firmware
int      text_store_ok(void);     // result of the last check or upload
uint32_t text_store_crc(void);    // CRC-32 of the text as it is in the flash now
void     text_store_load(void);   // the `load` command: receives a new text

uint32_t crc32_update(uint32_t crc, const void *data, size_t n); // start with 0

#endif // TEXT_STORE_H_
