# Builds without PlatformIO (the normal way to build and flash is `pio run`,
# see README.md):
#   make sim        the firmware's command line as a PC program
#   make check      compare its output with the tty client's (build/main)
#   make firmware   the firmware with a system arm-none-eabi-gcc + newlib
ROOT := ../..
OUT  := $(ROOT)/build/stm32f4

APP  := src/shell.c src/console.c src/text_store.c src/w25q.c \
        src/q_core.c src/q_search.c src/q_printer.c src/q_main.c src/q_about.c \
        src/q_data.c src/q_lut.c src/q_abouttxt.c
DEFS := -std=gnu11 -DQURAN_TEXT_EXTERNAL -DQURAN_NO_TUI -Iinclude
DEPS := $(wildcard include/*.h src/*.c ld/*.ld host/*.c) $(ROOT)/clients/tty/*.[ch] \
        $(ROOT)/core/*.[ch] Makefile

ARM  := arm-none-eabi-
CPU  := -mcpu=cortex-m4 -mthumb -mfloat-abi=soft

sim: $(OUT)/sim
firmware: $(OUT)/firmware.bin

generate:
	python3 scripts/gen.py

$(OUT)/sim: generate $(DEPS)
	@mkdir -p $(OUT)
	gcc -O2 -g -Wall $(DEFS) $(APP) host/hal_host.c -o $@

$(OUT)/firmware.elf: generate $(DEPS)
	@mkdir -p $(OUT)
	$(ARM)gcc $(CPU) -Os -Wall -ffunction-sections -fdata-sections $(DEFS) \
		$(APP) src/startup.c src/hal_stm32.c -T ld/stm32f411ce.ld -nostartfiles \
		--specs=nano.specs --specs=nosys.specs \
		-Wl,--gc-sections -Wl,-Map,$(OUT)/firmware.map -o $@
	$(ARM)size $@

$(OUT)/firmware.bin: $(OUT)/firmware.elf
	$(ARM)objcopy -O binary $< $@

check: $(OUT)/sim
	$(MAKE) -C $(ROOT) build/main
	python3 tools/check_parity.py $(OUT)/sim $(ROOT)/build/main

.PHONY: sim firmware generate check
