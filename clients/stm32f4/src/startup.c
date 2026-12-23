// Vector table and reset handler of the STM32F411.
#include <stdint.h>

extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
extern uint32_t end;
int  main(void);
void USART1_IRQHandler(void);
void SysTick_Handler(void);

#define STACK_PAINT 0x5ac3a50fu

__attribute__((noreturn)) void Reset_Handler(void) {
    uint32_t *src = &_sidata, *dst;
    for (dst = &_sdata; dst < &_edata; ) *dst++ = *src++;
    for (dst = &_sbss;  dst < &_ebss;  ) *dst++ = 0;

    // paint the free RAM, so the deepest stack use can be measured later
    uint32_t *sp;
    __asm__ volatile ("mov %0, sp" : "=r" (sp));
    for (dst = &end; dst < sp - 8; ) *dst++ = STACK_PAINT;

    main();
    for (;;) {}
}

// A fault lights the LED (PC13, active low) and stops.
static void Fault_Handler(void) {
    *(volatile uint32_t *) 0x40023830u |= 1u << 2;          // RCC_AHB1ENR: GPIOC
    *(volatile uint32_t *) 0x40020800u |= 1u << 26;         // GPIOC_MODER: PC13 output
    *(volatile uint32_t *) 0x40020818u  = 1u << (13 + 16);  // GPIOC_BSRR: low
    for (;;) {}
}

#define IRQ_COUNT 86
#define USART1_IRQ 37

__attribute__((section(".isr_vector"), used))
static void (*const vectors[16 + IRQ_COUNT])(void) = {
    [0]  = (void (*)(void)) &_estack,
    [1]  = Reset_Handler,
    [2]  = Fault_Handler, // NMI
    [3]  = Fault_Handler, // HardFault
    [4]  = Fault_Handler, // MemManage
    [5]  = Fault_Handler, // BusFault
    [6]  = Fault_Handler, // UsageFault
    [15] = SysTick_Handler,
    [16 + USART1_IRQ] = USART1_IRQHandler,
};
