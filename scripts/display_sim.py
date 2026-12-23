#!/usr/bin/env python3
"""Pretend to be a Bit Pirate, to drive the touch screen from a Mac.

The screen (display/) listens for BP1 link lines on its USB serial port, the
same lines a Bit Pirate sends over the header. This script sends them:

    python scripts/display_sim.py --port /dev/cu.usbmodem2101

Commands, one per line:
    mode I2C | SPI | UART | 1WIRE | LED | JTAG | CAN | HIZ
                         the mode with the Dock's default pins
    raw <line>           any line as it is, e.g. raw BP1|MODE|DIO
    conn usb | conn wifi <ip>
    adapter <name> [detail...]
    silent               stop the heartbeat (the screen shows "No Bit Pirate" after 12 s)
    noise                64 random bytes without a newline
    quit

Every line the screen sends is printed with "<-". While not silent, the
heartbeat and the current mode go out every 5 s, as the firmware does.
"""

from __future__ import annotations

import argparse
import os
import sys
import threading
import time

# The Dock's defaults (docs/bitpirate.md, "dock-pins"), in the order and
# wording of the firmware's PinoutTransformer. LED's pins are the ones the
# app sets (IO7 data); JTAG and CAN are the s3-devkit-n16-r8 / s3-devkit-touch
# defaults (JTAG_SCAN_PINS "4, 5, 6, 7, 15", CAN 4-7), off the loom.
MODES: dict[str, list[str]] = {
    "I2C": ["SDA GPIO 13", "SCL GPIO 12"],
    "SPI": ["MOSI GPIO 15", "MISO GPIO 18", "SCLK GPIO 16", "CS GPIO 17"],
    "UART": ["TX GPIO 18", "RX GPIO 17"],
    "1WIRE": ["DATA GPIO 13"],
    "LED": ["DATA GPIO 15", "CLOCK GPIO 16"],
    # The firmware lists at most four scan pins, the fourth with " ...".
    "JTAG": ["SCAN GPIO 4", "SCAN GPIO 5", "SCAN GPIO 6", "SCAN GPIO 7 ..."],
    "CAN": ["CS GPIO 4", "SCK GPIO 5", "SI GPIO 6", "SO GPIO 7"],
    "HIZ": [],
}

PERIOD_S = 5.0


def mode_line(mode: str) -> str:
    """The MODE line for a mode name, e.g. "BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"."""
    key = mode.upper()
    return "|".join(["BP1", "MODE", key, *MODES[key]])


def heartbeat() -> str:
    return "BP1|HB"


def conn_line(kind: str, ip: str | None = None) -> str:
    parts = ["BP1", "CONN", kind.upper()]
    if ip:
        parts.append(ip)
    return "|".join(parts)


def adapter_line(name: str, *detail: str) -> str:
    return "|".join(["BP1", "ADAPTER", name, *detail])


def noise() -> bytes:
    """64 random bytes with no newline: the screen must show no change."""
    return bytes(b if b != 0x0A else 0x0B for b in os.urandom(64))


def parse(command: str) -> tuple[str, list[str]]:
    """A command line -> (action, lines). Actions: send, silent, noise, quit, error."""
    words = command.strip().split()
    if not words:
        return ("error", ["empty command"])
    head, rest = words[0].lower(), words[1:]
    if head == "mode" and len(rest) == 1:
        try:
            return ("send", [mode_line(rest[0])])
        except KeyError:
            return ("error", [f"unknown mode {rest[0]}; one of {', '.join(MODES)}"])
    if head == "raw" and rest:
        return ("send", [command.strip()[len(words[0]) :].strip()])
    if head == "conn" and rest and rest[0].lower() in ("usb", "wifi"):
        return ("send", [conn_line(rest[0], rest[1] if len(rest) > 1 else None)])
    if head == "adapter" and rest:
        # "adapter Flash SPI flash" -> name "Flash", detail "SPI flash"
        detail = [" ".join(rest[1:])] if len(rest) > 1 else []
        return ("send", [adapter_line(rest[0], *detail)])
    if head in ("silent", "noise", "quit"):
        return (head, [])
    return ("error", [f"unknown command: {command.strip()}"])


class Sim:
    """The serial side: heartbeat thread, reader thread, and command actions."""

    def __init__(self, port: str):
        self.port = port
        self.ser = self._open()
        self.lock = threading.Lock()
        self.mode = mode_line("HIZ")
        self.quiet = False
        self.stop = threading.Event()

    def _open(self):
        import serial  # pyserial, a project dependency

        return serial.Serial(self.port, 115200, timeout=0.2)

    def _write(self, data: bytes) -> None:
        with self.lock:
            try:
                self.ser.write(data)
            except OSError:  # SerialException too: the screen reset or was unplugged
                pass  # the reader reconnects

    def reconnect(self) -> None:
        """The screen's USB went away (reset, replug): wait for it, then say who we are."""
        print("-- screen gone; waiting for it to come back", flush=True)
        while not self.stop.is_set():
            time.sleep(1.0)
            try:
                ser = self._open()
            except OSError:
                continue
            with self.lock:
                self.ser = ser
            print("-- screen back", flush=True)
            self.send(conn_line("usb"))
            self.send(self.mode)
            return

    def send(self, line: str) -> None:
        self._write((line + "\n").encode())
        print(f"-> {line}", flush=True)

    def reader(self) -> None:
        buf = b""
        while not self.stop.is_set():
            try:
                buf += self.ser.read(256)
            except OSError:
                buf = b""
                self.reconnect()
                continue
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                print(f"<- {raw.decode(errors='replace').strip()}", flush=True)

    def ticker(self) -> None:
        while not self.stop.wait(PERIOD_S):
            if not self.quiet:
                self._write(f"{heartbeat()}\n{self.mode}\n".encode())

    def run(self, commands) -> None:
        threading.Thread(target=self.reader, daemon=True).start()
        threading.Thread(target=self.ticker, daemon=True).start()
        self.send(conn_line("usb"))
        self.send(self.mode)
        for command in commands:
            if not command.strip():
                continue
            action, lines = parse(command)
            if action == "quit":
                break
            if action == "error":
                print(f"!! {lines[0]}", flush=True)
            elif action == "silent":
                self.quiet = True
                print("-- silent: no heartbeat until the next command", flush=True)
            elif action == "noise":
                self._write(noise())
                print("-> 64 random bytes", flush=True)
            else:
                self.quiet = False
                for line in lines:
                    if line.startswith("BP1|MODE|"):
                        self.mode = line
                    self.send(line)
        self.stop.set()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", required=True, help="the screen's USB port, e.g. /dev/cu.usbmodem2101")
    args = ap.parse_args(argv)
    print(__doc__.split("Commands, one per line:")[1].split("Every line")[0].rstrip(), flush=True)
    Sim(args.port).run(sys.stdin)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
