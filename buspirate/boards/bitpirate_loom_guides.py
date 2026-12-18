"""Loom wiring for the Bit Pirate modes the app has no panel for.

The firmware asks for each pin when one of these modes is entered (its default
is the last value used), so these are recommendations: they reuse the wire
positions of the app's I2C (IO0 SDA, IO1 SCL), SPI (IO4 MISO, IO5 CS, IO6 SCK,
IO7 MOSI) and UART (IO4 to the target's RX, IO5 from its TX) guides, and each
IO row says which GPIO to type. Targets are named as on the target, like the
app's own guides. The touch screen shows these (scripts/gen_display_tables.py).

Wire positions agreed with the owner on 2026-12-18.
"""

from typing import List, NamedTuple, Tuple

from .bitpirate_modes import DOCK_GPIOS

Row = Tuple[str, str, str]


class LoomGuide(NamedTuple):
    mode: str  # firmware ModeEnumMapper name
    title: str
    rows: List[Row]


GND: Row = ("GND", "GND", "always connect this first")


def _io(n: int, target: str, what: str, prompt: str = "") -> Row:
    """An IO row; ``prompt`` names the firmware's question when its words
    differ from the target's pin name."""
    where = f"at '{prompt}'" if prompt else "when asked"
    return (f"IO{n}", target, f"{what}; type {DOCK_GPIOS[n]} {where}")


#: The Bit Pirate's pins are 3.3 V: a module run from 5 V can pull them to 5 V.
_VOUT_NOTE = "set the dock's slide switch to 3V3 unless the module's pins stay at 3.3 V"


def _vout(note: str = _VOUT_NOTE) -> Row:
    return ("VOUT", "VCC", note)


_V33 = "set the dock's slide switch to 3V3: this part is 3.3 V only"

#: Modes with no wiring at all: the radio or the USB port is the interface.
NO_WIRING = ("USB", "BLUETOOTH", "WIFI", "EXPANDER")

GUIDES: List[LoomGuide] = [
    LoomGuide("HDUART", "Half-duplex UART", [
        GND, _io(4, "RX/TX", "one wire, both directions")]),
    LoomGuide("2WIRE", "2-wire", [
        GND, _io(0, "DATA", "data, both directions"), _io(1, "CLK", "clock"),
        _io(2, "RST", "reset"), _vout()]),
    LoomGuide("3WIRE", "3-wire", [
        GND, _io(5, "CS", "chip select"), _io(6, "SK", "clock"),
        _io(7, "DI", "Bit Pirate out, chip in"), _io(4, "DO", "chip out, Bit Pirate in"),
        _vout()]),
    LoomGuide("INFRARED", "Infrared", [
        GND, _io(0, "IR LED", "transmit, through the LED's resistor or driver"),
        _io(1, "RX OUT", "the receiver module's output"), _vout()]),
    LoomGuide("JTAG", "JTAG scan", [GND] + [
        _io(n, "SCAN", "any target pin to test") for n in range(8)]),
    LoomGuide("I2S", "I2S", [
        GND, _io(0, "BCLK", "bit clock"), _io(1, "LRCLK", "word select"),
        _io(2, "DATA", "audio data"), _vout()]),
    LoomGuide("CAN", "CAN (MCP2515)", [
        GND, ("IO5", "CS", "chip select; fixed at GPIO 17 in the touch build, nothing to type"), _io(6, "SCK", "clock"),
        _io(7, "SI", "Bit Pirate out, chip in"), _io(4, "SO", "chip out, Bit Pirate in"),
        _vout("a 5 V MCP2515 board drives SO at 5 V: use a 3V3 board or a level shifter")]),
    LoomGuide("ETHERNET", "Ethernet (W5500)", [
        GND, _io(5, "CS", "chip select"), _io(6, "SCK", "clock"),
        _io(7, "SI", "Bit Pirate out, chip in", "W5500 MOSI GPIO"),
        _io(4, "SO", "chip out, Bit Pirate in", "W5500 MISO GPIO"),
        _io(0, "INT", "interrupt", "W5500 IRQ GPIO"),
        _io(2, "RST", "optional: answer y to 'Use a RESET (RST) GPIO?'", "W5500 RST GPIO"),
        _vout(_V33)]),
    LoomGuide("SUBGHZ", "Sub-GHz (CC1101)", [
        GND, _io(6, "SCK", "clock"), _io(4, "MISO", "chip out, Bit Pirate in"),
        _io(7, "MOSI", "Bit Pirate out, chip in"), _io(5, "CS", "chip select"),
        _io(0, "GDO0", "the radio's data pin"), _vout(_V33)]),
    LoomGuide("RFID", "RFID (PN532)", [
        GND, _io(0, "SDA", "set the PN532's switches to I2C"), _io(1, "SCL", "clock"),
        _vout()]),
    LoomGuide("RF24", "nRF24", [
        GND, _io(0, "CE", "chip enable"), _io(5, "CSN", "chip select"),
        _io(6, "SCK", "clock"), _io(7, "MOSI", "Bit Pirate out, chip in"),
        _io(4, "MISO", "chip out, Bit Pirate in"), _vout(_V33)]),
    LoomGuide("FM", "FM (Si4713)", [
        GND, _io(0, "SDA", "data"), _io(1, "SCL", "clock"), _io(2, "RST", "reset"),
        _vout(_V33)]),
    LoomGuide("CELL", "Cellular modem", [
        # The firmware's prompts name the Bit Pirate's pins: 'MODEM RX GPIO'
        # is where the Bit Pirate receives, i.e. the modem's TX (review).
        GND, _io(4, "RX", "the Bit Pirate's TX drives the modem's receive pin", "MODEM TX GPIO"),
        _io(5, "TX", "the Bit Pirate's RX listens to the modem's transmit pin; "
            "check the modem's logic is 3.3 V, some are 1.8 V", "MODEM RX GPIO")]),
    LoomGuide("LORA", "LoRa (SX1262)", [
        GND, _io(6, "SCK", "clock"), _io(4, "MISO", "chip out, Bit Pirate in"),
        _io(7, "MOSI", "Bit Pirate out, chip in"), _io(5, "CS", "chip select"),
        _io(2, "RST", "reset"), _io(1, "BUSY", "busy"), _io(0, "DIO1", "interrupt"),
        _vout(_V33)]),
    LoomGuide("DIO", "DIO", [
        GND, ("ANY", "any pin", "use any IO wire; type its GPIO in each command"),
        _vout("only if the target takes its supply from the dock")]),
]
