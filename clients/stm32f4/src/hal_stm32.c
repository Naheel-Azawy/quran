// Board support for the WeAct BlackPill (STM32F411CE), registers only.
//   USART1  PA9 TX, PA10 RX          (to the FTDI adapter)
//   SPI1    PA4 CS, PA5 SCK, PA6 MISO, PA7 MOSI   (to the W25Q64)
//   LED     PC13, active low
// The clock is 96 MHz from the 25 MHz crystal, or from the internal 16 MHz
// oscillator if the crystal does not start.
#include <errno.h>
#include <stddef.h>
#include <stdint.h>

#include "hal.h"

#ifndef UART_BAUD
#define UART_BAUD 115200
#endif
#ifndef HSE_MHZ
#define HSE_MHZ 25
#endif

#define REG(a) (*(volatile uint32_t *) (a))

#define RCC_CR       REG(0x40023800)
#define RCC_PLLCFGR  REG(0x40023804)
#define RCC_CFGR     REG(0x40023808)
#define RCC_AHB1ENR  REG(0x40023830)
#define RCC_APB2ENR  REG(0x40023844)
#define FLASH_ACR    REG(0x40023c00)
#define PWR_CR       REG(0x40007000)
#define RCC_APB1ENR  REG(0x40023840)

#define GPIOA        0x40020000u
#define GPIOB        0x40020400u
#define GPIOC        0x40020800u
#define MODER(p)     REG((p) + 0x00)
#define OSPEEDR(p)   REG((p) + 0x08)
#define PUPDR(p)     REG((p) + 0x0c)
#define BSRR(p)      REG((p) + 0x18)
#define AFRL(p)      REG((p) + 0x20)
#define AFRH(p)      REG((p) + 0x24)

#define USART1_SR    REG(0x40011000)
#define USART1_DR    REG(0x40011004)
#define USART1_BRR   REG(0x40011008)
#define USART1_CR1   REG(0x4001100c)

#define SPI1_CR1     REG(0x40013000)
#define SPI1_SR      REG(0x40013008)
#define SPI1_DR      REG(0x4001300c)

#define SYST_CSR     REG(0xe000e010)
#define SYST_RVR     REG(0xe000e014)
#define SYST_CVR     REG(0xe000e018)
#define NVIC_ISER1   REG(0xe000e104)

#define SYSCLK_HZ    96000000u

static volatile uint32_t ticks;
void SysTick_Handler(void) { ++ticks; }

// ---------- UART receive ring ----------

// Uploads are stop-and-wait and read as they arrive, so the ring only has to
// cover typing or pasting while a command runs.
#define RX_SIZE 1024
static uint8_t           rx_buf[RX_SIZE];
static volatile uint32_t rx_head, rx_tail;
static volatile int      rx_interrupt; // a Ctrl-C arrived and is unread

void USART1_IRQHandler(void) {
    uint32_t sr = USART1_SR;
    if (sr & ((1u << 5) | (1u << 3))) {   // RXNE or ORE: reading DR clears both
        uint8_t  c = (uint8_t) USART1_DR;
        uint32_t next = (rx_head + 1) % RX_SIZE;
        if (c == 3) rx_interrupt = 1;
        if (next != rx_tail) {
            rx_buf[rx_head] = c;
            rx_head = next;
        }
    }
}

int hal_getc(uint32_t ms) {
    uint32_t start = ticks;
    while (rx_head == rx_tail) {
        if (ticks - start >= ms) return -1;
        __asm__ volatile ("wfi");
    }
    uint8_t c = rx_buf[rx_tail];
    rx_tail = (rx_tail + 1) % RX_SIZE;
    if (c == 3) rx_interrupt = 0;
    return c;
}

int hal_peek_interrupt(void) { return rx_interrupt; }

void hal_putc(uint8_t c) {
    while (!(USART1_SR & (1u << 7))) {}
    USART1_DR = c;
}

uint32_t hal_ms(void)      { return ticks; }
// the time of a key press, in core clock cycles
uint32_t hal_entropy(void) { return ticks * (SYSCLK_HZ / 1000) + SYST_CVR; }
void     hal_led(int on)   { BSRR(GPIOC) = on ? 1u << (13 + 16) : 1u << 13; }

// ---------- SPI1 ----------

void hal_spi_select(int selected) {
    while (SPI1_SR & (1u << 7)) {}        // BSY
    BSRR(GPIOA) = selected ? 1u << (4 + 16) : 1u << 4;
}

void hal_spi_transfer(const uint8_t *tx, uint8_t *rx, size_t n) {
    for (size_t i = 0; i < n; ++i) {
        while (!(SPI1_SR & (1u << 1))) {} // TXE
        SPI1_DR = tx ? tx[i] : 0xff;
        while (!(SPI1_SR & 1u)) {}        // RXNE
        uint8_t c = (uint8_t) SPI1_DR;
        if (rx) rx[i] = c;
    }
}

void hal_spi_miso_pb4(void) {
    RCC_AHB1ENR |= 1u << 1;                                      // GPIOB
    MODER(GPIOA) &= ~(3u << 12);                                 // PA6: input
    AFRL(GPIOB)  = (AFRL(GPIOB) & ~(0xfu << 16)) | (5u << 16);   // PB4: AF5
    PUPDR(GPIOB) = (PUPDR(GPIOB) & ~(3u << 8)) | (1u << 8);
    MODER(GPIOB) = (MODER(GPIOB) & ~(3u << 8)) | (2u << 8);
}

// ---------- start-up ----------

// Waits for a ready bit, with a bound: an absent crystal must not hang.
static int wait_set(volatile uint32_t *reg, uint32_t mask) {
    for (uint32_t i = 0; i < 1000000u; ++i)
        if (*reg & mask) return 1;
    return 0;
}

static void clock_init(void) {
    FLASH_ACR = 3u | (1u << 8) | (1u << 9) | (1u << 10); // 3 wait states, caches
    RCC_APB1ENR |= 1u << 28;                             // PWR
    PWR_CR |= 3u << 14;                                  // voltage scale 1

    RCC_CR |= 1u << 16;                                  // HSEON
    int hse = wait_set(&RCC_CR, 1u << 17);

    // VCO input 1 MHz, x192 = 192 MHz, /2 = 96 MHz SYSCLK
    uint32_t m = hse ? HSE_MHZ : 16;
    // M, N, P (0 = /2), source and Q; the reserved bits keep their reset value
    RCC_PLLCFGR = (RCC_PLLCFGR & ~0x0f437fffu) |
                  m | (192u << 6) | ((uint32_t) hse << 22) | (4u << 24);
    RCC_CR |= 1u << 24;                                  // PLLON
    if (!wait_set(&RCC_CR, 1u << 25)) for (;;) {}

    RCC_CFGR = (4u << 10);                               // APB1 = HCLK/2, APB2 = HCLK
    RCC_CFGR |= 2u;                                      // SYSCLK = PLL
    while ((RCC_CFGR & (3u << 2)) != (2u << 2)) {}
}

void hal_init(void) {
    clock_init();

    RCC_AHB1ENR |= (1u << 0) | (1u << 2);                // GPIOA, GPIOC
    RCC_APB2ENR |= (1u << 4) | (1u << 12);               // USART1, SPI1
    (void) RCC_APB2ENR;

    MODER(GPIOC) = (MODER(GPIOC) & ~(3u << 26)) | (1u << 26);
    hal_led(0);

    // PA4 output (CS), PA5..PA7 AF5 (SPI1), PA9, PA10 AF7 (USART1)
    BSRR(GPIOA) = 1u << 4;
    MODER(GPIOA) = (MODER(GPIOA) & ~((0xffu << 8) | (0xfu << 18)))
                 | (1u << 8) | (2u << 10) | (2u << 12) | (2u << 14)
                 | (2u << 18) | (2u << 20);
    OSPEEDR(GPIOA) |= (2u << 8) | (2u << 10) | (2u << 14) | (2u << 18);
    PUPDR(GPIOA) = (PUPDR(GPIOA) & ~((3u << 12) | (3u << 20))) | (1u << 12) | (1u << 20);
    AFRL(GPIOA) = (AFRL(GPIOA) & ~0xfff00000u) | 0x55500000u;
    AFRH(GPIOA) = (AFRH(GPIOA) & ~0x00000ff0u) | 0x00000770u;

    // mode 0, master, software NSS, APB2/4 = 24 MHz
    SPI1_CR1 = (1u << 2) | (1u << 3) | (1u << 8) | (1u << 9);
    SPI1_CR1 |= 1u << 6;

    USART1_BRR = (SYSCLK_HZ + UART_BAUD / 2) / UART_BAUD;
    USART1_CR1 = (1u << 13) | (1u << 5) | (1u << 3) | (1u << 2); // UE RXNEIE TE RE
    NVIC_ISER1 = 1u << (37 - 32);

    SYST_RVR = SYSCLK_HZ / 1000 - 1;
    SYST_CVR = 0;
    SYST_CSR = 7;
}

// ---------- heap and stack ----------

extern char     end, _heap_limit;
extern uint32_t _estack;
static char    *brk_end = &end;

void *_sbrk(ptrdiff_t n) {
    if (brk_end + n > &_heap_limit || brk_end + n < &end) {
        errno = ENOMEM;
        return (void *) -1;
    }
    char *old = brk_end;
    brk_end += n;
    return old;
}

size_t hal_heap_used(void) { return (size_t) (brk_end - &end); }

size_t hal_stack_used(void) {
    const uint32_t *p = (const uint32_t *) brk_end;
    while (p < &_estack && *p == 0x5ac3a50fu) ++p;
    return (size_t) ((const char *) &_estack - (const char *) p);
}
