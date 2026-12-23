/* STM32F411CE: 512 KB flash, 128 KB SRAM.
 * RAM from the bottom: .data, .bss, heap (grows up), then the stack, which
 * keeps STACK_SIZE bytes at the top that the heap may not enter. */

ENTRY(Reset_Handler)

STACK_SIZE = 24K;

MEMORY
{
    FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 512K
    RAM   (rwx) : ORIGIN = 0x20000000, LENGTH = 128K
}

_estack = ORIGIN(RAM) + LENGTH(RAM);

SECTIONS
{
    .isr_vector : { . = ALIGN(4); KEEP(*(.isr_vector)) . = ALIGN(4); } > FLASH
    .text       : { . = ALIGN(4); *(.text*) *(.glue_7) *(.glue_7t) . = ALIGN(4); } > FLASH
    .rodata     : { . = ALIGN(4); *(.rodata*) . = ALIGN(4); } > FLASH
    .ARM.extab  : { *(.ARM.extab* .gnu.linkonce.armextab.*) } > FLASH
    .ARM.exidx  : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } > FLASH

    _sidata = LOADADDR(.data);
    .data : { . = ALIGN(4); _sdata = .; *(.data*) . = ALIGN(4); _edata = .; } > RAM AT > FLASH
    .bss (NOLOAD) : { . = ALIGN(4); _sbss = .; *(.bss*) *(COMMON) . = ALIGN(4); _ebss = .; } > RAM

    . = ALIGN(8);
    end = .;
    PROVIDE(_end = .);
    _heap_limit = _estack - STACK_SIZE;
    ASSERT(end + 32K <= _heap_limit, "not enough RAM left for the heap")
}
