#include "hal.h"
#include "w25q.h"

static void command(const uint8_t *cmd, size_t n) {
    hal_spi_select(1);
    hal_spi_transfer(cmd, NULL, n);
}

static void command_addr(uint8_t op, uint32_t addr) {
    uint8_t cmd[4] = {op, (uint8_t) (addr >> 16), (uint8_t) (addr >> 8), (uint8_t) addr};
    command(cmd, sizeof cmd);
}

static void simple(uint8_t op) {
    command(&op, 1);
    hal_spi_select(0);
}

static int wait_ready(uint32_t ms) {
    uint32_t start = hal_ms();
    uint8_t  op = 0x05, status = 1;
    command(&op, 1);
    do {
        hal_spi_transfer(NULL, &status, 1);
    } while ((status & 1) && hal_ms() - start < ms);
    hal_spi_select(0);
    return (status & 1) ? -1 : 0;
}

void w25q_init(void) {
    simple(0xab); // release from power-down, if it was left there
    uint32_t start = hal_ms();
    while (hal_ms() - start < 2) {}
}

uint32_t w25q_id(void) {
    uint8_t op = 0x9f, id[3];
    command(&op, 1);
    hal_spi_transfer(NULL, id, sizeof id);
    hal_spi_select(0);
    return (uint32_t) id[0] << 16 | (uint32_t) id[1] << 8 | id[2];
}

size_t w25q_size(void) {
    uint32_t id = w25q_id();
    uint8_t  cap = id & 0xff;
    // a floating or shorted bus reads all ones or all zeros
    if ((id >> 16) == 0 || (id >> 16) == 0xff || cap < 0x14 || cap > 0x18) return 0;
    return (size_t) 1 << cap;
}

void w25q_read(uint32_t addr, void *dst, size_t n) {
    command_addr(0x03, addr); // plain read, good to 50 MHz
    hal_spi_transfer(NULL, dst, n);
    hal_spi_select(0);
}

int w25q_erase_sector(uint32_t addr) {
    simple(0x06); // write enable
    command_addr(0x20, addr);
    hal_spi_select(0);
    return wait_ready(1000);
}

int w25q_program(uint32_t addr, const void *src, size_t n) {
    const uint8_t *p = src;
    while (n > 0) {
        size_t room = W25Q_PAGE - addr % W25Q_PAGE;
        size_t k = n < room ? n : room;
        simple(0x06);
        command_addr(0x02, addr);
        hal_spi_transfer(p, NULL, k);
        hal_spi_select(0);
        if (wait_ready(100)) return -1;
        addr += k;
        p += k;
        n -= k;
    }
    return 0;
}
