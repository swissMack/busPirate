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


# -- guides and hidden pins (plan Task 2) --------------------------------------


def test_guides_cover_every_wired_mode_and_no_led_clock():
    from buspirate.boards.bitpirate_loom_guides import GUIDES
    text = gen.render()
    for mode in ("I2C", "SPI", "UART", "1WIRE", "LED", *(g.mode for g in GUIDES)):
        assert f'{{"{mode}", ' in text, mode
    assert '{"LED", "CLOCK"}' in text


def test_every_guide_starts_with_gnd():
    for mode, _title, steps in gen.guides():
        assert steps[0][0] == "GND", mode


def test_i2c_guide_is_the_apps_i2c_panel():
    from buspirate.boards.bitpirate import BOARD

    panel = [(BOARD.wiring["panels"]["i2c"]["wiring"][i]["target"]) for i in range(4)]
    steps = dict((m, s) for m, _t, s in gen.guides())["I2C"]
    assert [s[0] for s in steps] == ["GND", "IO0", "IO1", "VOUT"]
    assert sorted(s[1] for s in steps) == sorted(panel)


def test_led_guide_is_powered_from_5v():
    steps = dict((m, s) for m, _t, s in gen.guides())["LED"]
    assert [s[0] for s in steps] == ["GND", "IO7", "DevKit 5V"]


def test_c_strings_are_escaped():
    assert gen.c_string('say "hi" \\ there') == '"say \\"hi\\" \\\\ there"'


def test_tables_are_one_object_across_files():
    # The screen compares pointers into LOOM and GUIDES; plain constexpr gives
    # every .cpp its own copy and those comparisons fail.
    text = gen.render()
    for name in ("LOOM[", "GUIDES[", "HIDDEN["):
        assert f"inline constexpr" in text.split(name)[0].splitlines()[-1], name
