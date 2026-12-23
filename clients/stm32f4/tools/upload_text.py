#!/usr/bin/env python3
"""Writes build/text.bin to the board's SPI flash through the running firmware.

    python3 upload_text.py --port /dev/ttyUSB0 [path/to/text.bin]

Needs pyserial. Close the serial monitor first: only one program can use the
port. The protocol is described in src/text_store.c.
"""
import argparse
import os
import struct
import sys
import time
import zlib

import serial  # pip install pyserial

CHUNK = 4096
MAGIC = 0x54585451
DEFAULT = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "..", "..", "..", "build", "text.bin")


def reply(port):
    c = port.read(1)
    if not c:
        sys.exit("\nno answer from the board")
    if c == b"X":
        sys.exit("\nthe board refused: " + port.readline().decode(errors="replace").strip())
    return c


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("text", nargs="?", default=DEFAULT)
    ap.add_argument("--port", required=True)
    ap.add_argument("--baud", type=int, default=115200)
    a = ap.parse_args()

    with open(a.text, "rb") as f:
        text = f.read()

    with serial.serial_for_url(a.port, a.baud, timeout=10) as port:  # a port name or a URL
        port.write(b"\x03")  # leave any half-typed line
        time.sleep(0.2)
        port.reset_input_buffer()
        port.write(b"load\r")
        while True:
            line = port.readline()
            if not line:
                sys.exit("no answer: is the firmware running (BOOT0 released, reset pressed)?")
            if line.strip() == b"READY":
                break
            if b"No SPI flash" in line:
                sys.exit(line.decode().strip())

        port.write(struct.pack("<III", MAGIC, len(text), zlib.crc32(text)))
        if reply(port) != b"K":
            sys.exit("unexpected answer")

        start, at, retries = time.time(), 0, 0
        while at < len(text):
            chunk = text[at:at + CHUNK]
            port.write(chunk + struct.pack("<I", zlib.crc32(chunk)))
            answer = reply(port)
            if answer == b"K":
                at, retries = at + len(chunk), 0
                print(f"\r{100 * at // len(text):3d}%  {at}/{len(text)} bytes",
                      end="", flush=True)
            elif answer == b"R" and retries < 5:
                retries += 1
            else:
                sys.exit("\ntransfer failed")
        print("\nverifying...", flush=True)
        if reply(port) != b"D":
            sys.exit("unexpected answer")
        print(f"done in {time.time() - start:.0f} s")


if __name__ == "__main__":
    main()
