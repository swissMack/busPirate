# App wiring tables as wire-colour bands — design (short)

**Date:** 2026-12-18 · **Status:** approved by the owner in conversation

## Intent
The owner likes the touch screen's wiring page: each wire is a band filled with
its Bus Pirate 6 loom colour, which is "very easy to use". The browser app's
wiring tables should look the same, and the LED strip's power wire should read
**DevKit 5V** in the app as on the screen.

## Goals
- Every wiring-table row whose wire has a colour is a band in that colour:
  Bit Pirate dock rows, Bus Pirate 6 rows (newly coloured, see below), and the
  v3/v4 Seeed cable rows.
- The band's fill, text (black or white) and outline use the screen's own rule
  and shades (`SHADES`, `text_colour`, `outline_colour`), so app and screen match.
- A wire that is not on the loom (the LED strip's DevKit 5V) is a **dark slate**
  band (`#37474F`, the screen's `OFF_LOOM`) with white text and a **dashed
  outline**, so it can never be mistaken for IO6's light grey wire (owner).
- The LED strip's power row reads `DevKit 5V → 5V`, note "from the DevKit's
  5V pin, never VIO". The screen's guide takes the same label from the app.
- Bus Pirate 6 panels get the loom colours (`BP6_CABLE`), and its caveat says
  the colours are the BP6 loom's, with the case labels as the fallback (owner).
- Bands keep their real colours in the light theme too.

## Non-goals
- No restyle of the rest of the app (background, buttons, status colours).
- The hook-up drawings above the table are unchanged.
- The MCP servers' wiring (colour names) is unchanged.
- The screen keeps a solid edge on its slate band (LVGL draws no dashed borders).

## Approaches
- **A. Wire bands in the wiring tables** — chosen by the owner.
- B. The screen's whole look across the app — rejected: a big restyle that would
  drop the light theme, and the bands are what the owner valued.

## Decided how
- The shade table and contrast rules move from `scripts/gen_display_tables.py`
  into one app module both the generator and the web server import.
- The server sends the app a colour → band style map (fill, text, outline) for
  every colour a wiring row can carry; the browser only looks it up.
- A panel whose rows have no colour at all keeps today's plain table.

## Left to the builder
Exact CSS sizes, and where the map travels in the state JSON.
