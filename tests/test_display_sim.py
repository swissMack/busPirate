"""The Mac-side Bit Pirate simulator that drives the touch screen (scripts/display_sim.py)."""

import importlib.util
from pathlib import Path

import pytest

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "display_sim.py"
_spec = importlib.util.spec_from_file_location("display_sim", _PATH)
sim = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sim)


@pytest.mark.parametrize(
    "mode,line",
    [
        ("I2C", "BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"),
        ("SPI", "BP1|MODE|SPI|MOSI GPIO 15|MISO GPIO 18|SCLK GPIO 16|CS GPIO 17"),
        ("UART", "BP1|MODE|UART|TX GPIO 18|RX GPIO 17"),
        ("1WIRE", "BP1|MODE|1WIRE|DATA GPIO 13"),
        ("LED", "BP1|MODE|LED|DATA GPIO 15|CLOCK GPIO 16"),
        # The firmware lists at most four scan pins, the fourth with " ..." (PinoutTransformer).
        ("JTAG", "BP1|MODE|JTAG|SCAN GPIO 1|SCAN GPIO 3|SCAN GPIO 5|SCAN GPIO 7 ..."),
        ("CAN", "BP1|MODE|CAN|CS GPIO 1|SCK GPIO 0|SI GPIO 2|SO GPIO 3"),
        ("HIZ", "BP1|MODE|HIZ"),
    ],
)
def test_mode_line_uses_dock_defaults(mode, line):
    assert sim.mode_line(mode) == line


def test_mode_line_is_case_insensitive():
    assert sim.mode_line("i2c") == sim.mode_line("I2C")


def test_unknown_mode_is_refused():
    with pytest.raises(KeyError):
        sim.mode_line("NOPE")


def test_lines_fit_the_link_limit():
    for mode in sim.MODES:
        assert len(sim.mode_line(mode)) <= 200


def test_heartbeat_and_conn():
    assert sim.heartbeat() == "BP1|HB"
    assert sim.conn_line("usb") == "BP1|CONN|USB"
    assert sim.conn_line("wifi", "192.168.1.50") == "BP1|CONN|WIFI|192.168.1.50"


def test_adapter_line():
    assert sim.adapter_line("Flash", "SPI flash") == "BP1|ADAPTER|Flash|SPI flash"


def test_noise_has_no_newline_and_is_64_bytes():
    n = sim.noise()
    assert len(n) == 64 and b"\n" not in n


def test_command_parsing():
    assert sim.parse("mode SPI") == ("send", [sim.mode_line("SPI")])
    assert sim.parse("raw BP1|HB") == ("send", ["BP1|HB"])
    assert sim.parse("conn wifi 10.0.0.2") == ("send", ["BP1|CONN|WIFI|10.0.0.2"])
    assert sim.parse("adapter Flash SPI flash") == ("send", ["BP1|ADAPTER|Flash|SPI flash"])
    assert sim.parse("silent") == ("silent", [])
    assert sim.parse("noise")[0] == "noise"
    assert sim.parse("mode NOPE")[0] == "error"
