"""The touch display's generated tables must match the app's loom."""

import importlib.util
from pathlib import Path

from buspirate.boards.bitpirate_modes import DOCK_GPIOS
from buspirate.boards.bp6 import BP6_CABLE

_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "gen_display_tables.py"
_spec = importlib.util.spec_from_file_location("gen_display_tables", _SCRIPT)
gen = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gen)


def test_generated_header_is_fresh():
    assert gen.HEADER.read_text() == gen.render(), "run: python scripts/gen_display_tables.py"


def test_loom_matches_app():
    text = gen.render()
    for n, gpio in enumerate(DOCK_GPIOS):
        assert f'{{"IO{n}", {gpio}, {{"{BP6_CABLE[f"IO{n}"]}"' in text
    assert '{"GND", -1, {"black"' in text
    assert '{"VOUT", -2, {"red"' in text


def test_every_loom_colour_has_a_shade():
    assert set(BP6_CABLE.values()) <= set(gen.SHADES)


def test_text_colour_readable():
    assert gen.text_colour(0xFDD835) == 0x000000  # yellow: black text
    assert gen.text_colour(0x000000) == 0xFFFFFF  # black: white text
    assert gen.text_colour(0xFAFAFA) == 0x000000  # white: black text
    assert gen.text_colour(gen.SHADES["orange"]) == 0x000000
    assert gen.text_colour(gen.SHADES["brown"]) == 0xFFFFFF


def test_dark_bands_get_an_outline():
    assert gen.outline_colour(gen.SHADES["black"]) != 0x000000
    assert gen.outline_colour(gen.SHADES["yellow"]) == 0x000000
