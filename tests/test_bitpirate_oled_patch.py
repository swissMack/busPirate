"""The OLED firmware patch must name loom wires exactly as the app does."""

import re
from pathlib import Path

from buspirate.boards.bp6 import BP6_CABLE

PATCH = Path(__file__).resolve().parent.parent / "firmware" / "bitpirate-1.8-oled.patch"
LABELS = set(BP6_CABLE)


def _added_lines():
    return [line[1:] for line in PATCH.read_text().splitlines() if line.startswith("+")]


def test_oled_patch_colours_match_bp6_cable():
    pairs = {}
    for line in _added_lines():
        for label, colour in re.findall(r'\{"([A-Z0-9]+)",\s*"([a-z]+)"\}', line):
            if label in LABELS:
                pairs[label] = colour
    assert pairs == BP6_CABLE


def test_oled_patch_uses_gpio_8_9():
    added = "\n".join(_added_lines())
    assert "-DOLED_SDA_PIN=8" in added
    assert "-DOLED_SCL_PIN=9" in added
