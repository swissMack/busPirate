"""Wire bands: each wiring row drawn in its wire's colour, as on the touch screen.

One table of shades and one contrast rule, shared by the web app and
scripts/gen_display_tables.py (the Waveshare touch screen), so the two always
show a wire the same way.
"""

from __future__ import annotations

from typing import Dict, Optional

#: Screen shade (0xRRGGBB) for each loom colour name. Tuned on the real
#: screen against the Bus Pirate 6 loom.
SHADES: Dict[str, int] = {
    "red": 0xE53935,
    "orange": 0xFB8C00,
    "yellow": 0xFDD835,
    "green": 0x43A047,
    "blue": 0x1E88E5,
    "purple": 0x8E24AA,
    "brown": 0xA0522D,  # 0x795548 looked black on the screen (owner, 2026-12-17)
    "grey": 0x9E9E9E,
    "white": 0xFAFAFA,
    "black": 0x000000,
}

#: The screen's background; dark bands get an outline so they stay visible on it.
BACKGROUND = 0x101418
OUTLINE_GREY = 0x9E9E9E
#: A wire that is not on the loom (the LED strip's DevKit 5V): dark slate,
#: far from IO6's light grey (owner, 2026-12-18).
OFF_LOOM = 0x37474F
#: The colour key of a wire from the DevKit itself. Distinct from "", which
#: only means "no single colour" (DIO's "IO0–IO7" row is the loom's own wires).
OFF_LOOM_KEY = "devkit"


def _luminance(rgb: int) -> float:
    """Relative luminance (WCAG) of a 0xRRGGBB colour, 0..1."""

    def channel(c: int) -> float:
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (rgb >> 16) & 0xFF, (rgb >> 8) & 0xFF, rgb & 0xFF
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def text_colour(rgb: int) -> int:
    """Black or white text, whichever contrasts more with the band (WCAG)."""
    lum = _luminance(rgb)
    on_black = (lum + 0.05) / 0.05
    on_white = 1.05 / (lum + 0.05)
    return 0x000000 if on_black >= on_white else 0xFFFFFF


def outline_colour(rgb: int) -> int:
    """A grey outline for bands too dark to see on the background, else none (black)."""
    return OUTLINE_GREY if _luminance(rgb) < 0.12 else 0x000000


def _css(rgb: int) -> str:
    return f"#{rgb:06x}"


def band(colour: str) -> Optional[dict]:
    """The band for a shade name ("grey") or a "#rrggbb" colour; None for ""."""
    if not colour:
        return None
    rgb = SHADES[colour] if colour in SHADES else int(colour.lstrip("#"), 16)
    outline = outline_colour(rgb)
    return {
        "fill": _css(rgb),
        "text": _css(text_colour(rgb)),
        "outline": _css(outline) if outline else "",
    }


def off_loom_band() -> dict:
    """A wire from the DevKit itself, not the loom: slate with a dashed edge."""
    return {"fill": _css(OFF_LOOM), "text": _css(0xFFFFFF), "outline": "dashed"}


def wire_bands() -> Dict[str, dict]:
    """Every colour a wiring row can carry -> its band; "devkit" -> the off-loom band."""
    from buspirate.web.wiring import SEEED_CABLE

    bands = {name: band(name) for name in SHADES}
    bands.update({hexcode: band(hexcode) for _, hexcode, _ in SEEED_CABLE})
    bands[OFF_LOOM_KEY] = off_loom_band()
    return bands
