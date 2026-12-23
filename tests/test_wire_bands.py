"""The app's wire bands use the touch screen's shades and contrast rules."""

from buspirate.boards.bp6 import BP6_CABLE
from buspirate.web.wiring import SEEED_CABLE
from buspirate.web.wire_bands import band, wire_bands


def test_grey_band_is_light_grey_with_black_text():
    assert band("grey") == {"fill": "#9e9e9e", "text": "#000000", "outline": ""}


def test_black_band_gets_white_text_and_a_grey_outline():
    assert band("black")["text"] == "#ffffff"
    assert band("black")["outline"] == "#9e9e9e"


def test_a_hex_colour_keeps_its_own_fill():
    assert band("#9b59d6")["fill"] == "#9b59d6"


def test_off_loom_band_is_dashed_slate_not_io6_grey():
    off = wire_bands()["devkit"]
    assert off == {"fill": "#37474f", "text": "#ffffff", "outline": "dashed"}
    assert off["fill"] != band("grey")["fill"]


def test_a_row_with_no_colour_is_not_called_off_the_loom():
    # DIO's "IO0–IO7" row has no single colour, but it is the loom's own
    # wires: only an explicit "devkit" row is drawn as off the loom.
    assert "" not in wire_bands()


def test_every_cable_colour_has_a_band():
    bands = wire_bands()
    for _, hexcode, _ in SEEED_CABLE:
        assert hexcode in bands
    for name in BP6_CABLE.values():
        assert name in bands
