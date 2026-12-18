"""Loom wiring guides for the Bit Pirate modes the app has no panel for.

The touch screen shows them; the firmware asks for each pin at mode entry, so
every IO row tells the owner which GPIO number to type.
"""

import re

from buspirate.boards.bitpirate_loom_guides import GUIDES, NO_WIRING
from buspirate.boards.bitpirate_modes import DOCK_GPIOS

#: ModeEnumMapper's names in firmware 1.8 (src/Enums/ModeEnum.h).
FIRMWARE_MODES = {
    "HIZ", "1WIRE", "UART", "HDUART", "I2C", "SPI", "2WIRE", "3WIRE", "DIO", "LED",
    "INFRARED", "USB", "BLUETOOTH", "WIFI", "JTAG", "I2S", "CAN", "ETHERNET", "SUBGHZ",
    "RFID", "RF24", "FM", "CELL", "LORA", "EXPANDER",
}
#: Modes the screen already guides from the app's own panels.
APP_GUIDED = {"I2C", "SPI", "UART", "1WIRE", "LED"}

IO = re.compile(r"IO([0-7])$")


def test_every_firmware_mode_is_guided_or_needs_no_wiring():
    guided = {g.mode for g in GUIDES}
    assert guided | APP_GUIDED | set(NO_WIRING) | {"HIZ"} == FIRMWARE_MODES
    assert not guided & APP_GUIDED


def test_rows_use_loom_labels_and_start_with_gnd():
    for g in GUIDES:
        assert g.rows[0][0] == "GND", g.mode
        for io, target, note in g.rows:
            assert io in ("GND", "VOUT", "DevKit 5V", "ANY") or IO.match(io), (g.mode, io)
            assert target and note, (g.mode, io)


def test_io_rows_name_the_gpio_to_type():
    for g in GUIDES:
        for io, target, note in g.rows:
            m = IO.match(io)
            if m and not (g.mode == "CAN" and target == "CS"):  # CS is fixed at build time
                assert f"type {DOCK_GPIOS[int(m.group(1))]}" in note, (g.mode, io, note)


def test_no_wire_carries_two_signals():
    for g in GUIDES:
        ios = [io for io, _t, _n in g.rows if IO.match(io)]
        assert len(ios) == len(set(ios)), g.mode


def test_the_agreed_wire_positions():
    rows = {g.mode: {t: io for io, t, _n in g.rows} for g in GUIDES}
    assert rows["CAN"] == {"GND": "GND", "CS": "IO5", "SCK": "IO6", "SI": "IO7", "SO": "IO4", "VCC": "VOUT"}
    assert rows["LORA"]["DIO1"] == "IO0" and rows["LORA"]["BUSY"] == "IO1" and rows["LORA"]["RST"] == "IO2"
    assert [io for io, t, _n in next(g for g in GUIDES if g.mode == "JTAG").rows if t == "SCAN"] == [
        f"IO{n}" for n in range(8)]
    assert rows["HDUART"]["RX/TX"] == "IO4"
    # targets are the modem's pins, as in the app's UART guide
    assert rows["CELL"] == {"GND": "GND", "RX": "IO4", "TX": "IO5"}


def test_dio_guide_is_any_wire():
    dio = next(g for g in GUIDES if g.mode == "DIO")
    assert [io for io, _t, _n in dio.rows] == ["GND", "ANY", "VOUT"]
