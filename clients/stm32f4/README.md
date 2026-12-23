# Quran on an STM32F411 BlackPill

The command line of the tty client, running on the microcontroller and used
from a PC over a UART. The interactive reader (`-t`) is not included.

## Hardware

- WeAct BlackPill, STM32F411CEU6
- Winbond W25Q64JV SPI flash (W25Q64JVSIQ), 8 MB
- FTDI USB-UART adapter set to **3.3 V** logic

| Flash (SOIC-8)  | BlackPill                     |
|-----------------|-------------------------------|
| 1 CS            | PA4                           |
| 2 DO (MISO)     | PA6 (PB4 on V2.0 boards)      |
| 3 WP, 7 HOLD    | 3V3                           |
| 4 GND           | GND                           |
| 5 DI (MOSI)     | PA7                           |
| 6 CLK           | PA5                           |
| 8 VCC           | 3V3, with 100 nF to GND       |

The chip fits the footprint on the back of the board. The firmware tries PA6
first and PB4 if no flash answers there.

| FTDI | BlackPill |
|------|-----------|
| RXD  | PA9       |
| TXD  | PA10      |
| GND  | GND       |

Power the board from its USB connector (or the adapter's 3V3 pin, if it can
supply enough current).

## Build and flash

Needs PlatformIO, and on the PATH what the tty build needs to generate the
data: `make`, `node`, `npm`.

    cd clients/stm32f4
    pio run

To flash through the FTDI adapter (the chip's ROM bootloader, no ST-Link):
hold BOOT0, press and release NRST, release BOOT0, then

    pio run -t upload
    # press NRST

## Load the text (once)

The text (712 KB) does not fit the 512 KB of internal flash, so it lives in
the SPI flash. With the firmware running and no serial monitor open:

    pio run -t upload_text

or `python3 tools/upload_text.py --port /dev/ttyUSB0` (needs `pyserial`).
Expect about 75 s at 115200 baud (an estimate, not timed on hardware). Repeat
only if the text data changes; the firmware refuses a text from another build.

## Use

    pio device monitor

Type the tty client's commands, with or without the leading `quran`:

    quran> -p 5
    quran> quran -s -a 2 255
    quran> -f "الرحمن الرحيم"
    quran> 36
    quran> -h

A line with only `quran` prints a random page. Extra commands: `info` (flash
ID, text CRC, stack and heap use) and `load` (used by the upload tool).
Ctrl-C drops the rest of a command's output.

The board sends UTF-8 text in logical order, the same as `quran -b` on a PC: no
reordering, shaping or wrapping. That is left to the host. A terminal with bidi
support can show it as it is; otherwise pass captured output through the
`fribidi` program, for example `fribidi -w 75 captured.txt`. Page layout
(justification, tatweel, headers) is done on the board. Negative ayas need
`--`, as on the PC: `-a 2 -- -1`.

## How it fits together

- `src/q_*.c` compile the shared sources: `core/`, `clients/tty/main.c`,
  `about.c`. `include/shim.h` redirects their terminal I/O.
- `QURAN_TEXT_EXTERNAL` (see `core/quran_defs.h`) keeps the tables in internal
  flash and makes `quran_read()` fetch each aya from the SPI flash.
- Settings: `UART_BAUD` (`platformio.ini`, together with `monitor_speed`; pass
  `--baud` to the upload tool), `HSE_MHZ` (default 25; add `-DHSE_MHZ=8` for a
  board with an 8 MHz crystal).

| Resource       | Use          | Available |
|----------------|--------------|-----------|
| Internal flash | about 81 KB | 512 KB    |
| Static RAM     | about 36 KB | 128 KB    |

## Testing without the board

    make sim      # the same command line as a PC program, emulated flash
    make check    # upload to it, then compare with build/main (tty client)
    make firmware # ARM build with a system arm-none-eabi-gcc
