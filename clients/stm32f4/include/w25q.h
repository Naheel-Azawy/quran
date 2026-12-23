// Winbond W25Q serial NOR flash (tested command set of the W25Q64JV).
#ifndef W25Q_H_
#define W25Q_H_

#include <stddef.h>
#include <stdint.h>

#define W25Q_SECTOR 4096u
#define W25Q_PAGE    256u

void     w25q_init(void);
uint32_t w25q_id(void);   // JEDEC: manufacturer, type, capacity (W25Q64JV: ef4017)
size_t   w25q_size(void); // bytes, 0 if no flash answers
void     w25q_read(uint32_t addr, void *dst, size_t n);
int      w25q_erase_sector(uint32_t addr);                        // 0 on success
int      w25q_program(uint32_t addr, const void *src, size_t n);  // into erased sectors

#endif // W25Q_H_
