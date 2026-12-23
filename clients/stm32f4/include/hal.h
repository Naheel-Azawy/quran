// What the application needs from the hardware. src/hal_stm32.c implements it
// for the board, host/hal_host.c for the PC simulator.
#ifndef HAL_H_
#define HAL_H_

#include <stddef.h>
#include <stdint.h>

void     hal_init(void);
void     hal_putc(uint8_t c);       // blocks until the UART takes the byte
int      hal_getc(uint32_t ms);     // a received byte, or -1 after ms
int      hal_peek_interrupt(void);  // non-zero if Ctrl-C has been received
uint32_t hal_ms(void);              // milliseconds since start
uint32_t hal_entropy(void);         // a seed for the random page
void     hal_led(int on);

// SPI flash bus: select, any number of transfers, deselect. A NULL tx sends
// 0xFF, a NULL rx drops what comes back.
void hal_spi_select(int selected);
void hal_spi_transfer(const uint8_t *tx, uint8_t *rx, size_t n);

// Moves MISO from PA6 to PB4, where BlackPill V2.0 routes the flash footprint.
void hal_spi_miso_pb4(void);

// Memory use, for the `info` command (0 where it cannot be measured).
size_t hal_stack_used(void);
size_t hal_heap_used(void);

#endif // HAL_H_
