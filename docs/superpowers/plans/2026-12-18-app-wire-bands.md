# App wire-colour bands Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The app's wiring tables show each wire as a band in its loom/cable colour, matching the touch screen, with the LED strip's power wire as a dashed dark-slate "DevKit 5V" band.

**Architecture:** The screen's shade table and contrast rules move into one Python module (`buspirate/web/wire_bands.py`) that the display generator and the web server both import. The server sends the browser a colour → band style map; `wiringCard()` in app.js looks each row's colour up and draws a band. BP6 panel rows gain `BP6_CABLE` colours.

**Tech Stack:** Python 3 (pytest), vanilla JS + CSS (jsdom UI test `make ui-test`), C++ LVGL display (PlatformIO native tests).

**Spec:** `docs/superpowers/specs/2026-12-18-app-wire-bands-design.md`

## Global Constraints

- Shades are the screen's: red E53935, orange FB8C00, yellow FDD835, green 43A047, blue 1E88E5, purple 8E24AA, brown A0522D, grey 9E9E9E, white FAFAFA, black 000000.
- Off-loom band: fill `#37474F`, text white, dashed outline; IO6 stays `#9E9E9E` with black text.
- Text colour: black or white by WCAG contrast (`text_colour`); outline grey `#9E9E9E` when luminance < 0.12 (`outline_colour`).
- LED power row: signal `DevKit 5V`, target `5V`, note `from the DevKit's 5V pin, never VIO`.
- BP6 caveat: `Colours are the Bus Pirate 6 loom's. If your cable's differ, follow the labels printed on the Bus Pirate 6's case.`
- MCP wiring (colour names) unchanged; rest of the app's look unchanged; light theme keeps real wire colours.
- Add files to git by name, never `git add -A`. Commit messages end with the Co-Authored-By line.

## Review Focus

- A panel whose rows have no colour at all (any board without a cable map): keeps today's plain table, no slate bands.
- v3/v4 Seeed rows carry hex colours (`#9b59d6`), not names: the map must cover them, or they lose their colour.
- The display must not read "DevKit DevKit 5V" once the app's label changes.
- Light theme: band text stays readable (band sets its own text colour, not `var(--text)`).
- The Bit Pirate dock diagram rings pins by `wire.signal`; "DevKit 5V" is not a dock pin and must not break the diagram.

---

### Task 1: Shared wire-band shades

**Files:**
- Create: `buspirate/web/wire_bands.py`
- Modify: `scripts/gen_display_tables.py` (import SHADES, BACKGROUND, OUTLINE_GREY, text_colour, outline_colour from the new module; delete its own copies)
- Test: `tests/test_wire_bands.py`

**Interfaces:**
- Produces: `SHADES: Dict[str, int]`, `OFF_LOOM = 0x37474F`, `text_colour(rgb:int)->int`, `outline_colour(rgb:int)->int`, `band(colour: str) -> Optional[dict]` returning `{"fill": "#rrggbb", "text": "#rrggbb", "outline": "#rrggbb" or ""}` for a shade name or a `#rrggbb` hex, `None` for `""`; `off_loom_band() -> dict` `{"fill": "#37474f", "text": "#ffffff", "outline": "dashed"}`; `wire_bands() -> dict` mapping every SHADES name and every `SEEED_CABLE` hex to `band()`, plus key `""` → `off_loom_band()`.

- [ ] **Step 1: Write the failing tests** in `tests/test_wire_bands.py`:
  - `band("grey") == {"fill": "#9e9e9e", "text": "#000000", "outline": ""}`
  - `band("black")["outline"] == "#9e9e9e"` and `band("black")["text"] == "#ffffff"`
  - `band("#9b59d6")["fill"] == "#9b59d6"`
  - `wire_bands()[""] == {"fill": "#37474f", "text": "#ffffff", "outline": "dashed"}` and its fill differs from `band("grey")["fill"]`
  - every `SEEED_CABLE` hex and every `BP6_CABLE` value is a key of `wire_bands()`
- [ ] **Step 2:** `.venv/bin/python -m pytest -q tests/test_wire_bands.py` — Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the module (move the luminance/contrast code verbatim from the generator); point the generator at it.
- [ ] **Step 4:** `.venv/bin/python -m pytest -q tests/test_wire_bands.py tests/test_display_tables.py` — Expected: PASS (the generated header is unchanged: `python scripts/gen_display_tables.py && git diff --stat display/src/generated` shows nothing).
- [ ] **Step 5: Commit** `buspirate/web/wire_bands.py scripts/gen_display_tables.py tests/test_wire_bands.py` — "app: the screen's wire shades in one module".

### Task 2: Bus Pirate 6 panels in loom colours

**Files:**
- Modify: `buspirate/boards/bp6.py` (a `_bp6_wire(pin, target, note)` helper that sets `colour = BP6_CABLE.get(pin, "")`; use it for `_BP6_GND`, `_BP6_VOUT` and every `wire("IOn", ...)` row; new caveat text from Global Constraints)
- Test: `tests/test_dashboard.py` (or the BP6 dashboard test file that already loads BP6 panels)

- [ ] **Step 1: Write the failing test** `test_bp6_panels_show_the_loom_colours`: for every BP6 panel row whose signal is in `BP6_CABLE`, `row["colour"] == BP6_CABLE[row["signal"]]`; the SPI panel's IO6 row colour is `"grey"`; the board caveat starts with `"Colours are the Bus Pirate 6 loom's"`.
- [ ] **Step 2:** run it — Expected: FAIL (colour `""`).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `.venv/bin/python -m pytest -q` — Expected: all pass (fix any test that pinned the old caveat to the new text).
- [ ] **Step 5: Commit** — "bp6: wiring rows carry the loom colours".

### Task 3: LED strip power row reads DevKit 5V

**Files:**
- Modify: `buspirate/boards/bitpirate_modes.py:140` → `("DevKit 5V", "5V", "from the DevKit's 5V pin, never VIO")`
- Modify: `display/src/core/ScreenState.cpp` `wiredRows()`: off-loom label is `step.io` as-is (drop the `"DevKit " +` prefix)
- Regenerate: `display/src/generated/WiringTables.h` (`python scripts/gen_display_tables.py`)
- Modify tests: `tests/test_bitpirate_modes.py:434` → `("DevKit 5V", "5V") in rows`; `tests/test_display_tables.py:71` → `["GND", "IO7", "DevKit 5V"]`; `tests/test_bitpirate_loom_guides.py:34` allowance `"5V"` → `"DevKit 5V"`; `display/test/test_core/test_core.cpp` LED test unchanged (still expects `"DevKit 5V"`, must still pass).
- Docs: `grep -rn "dock 5V pin" docs buspirate` — update any LED wording to the new note.

- [ ] **Step 1:** Change the three Python tests' expectations — run them, Expected: FAIL.
- [ ] **Step 2:** Change the row, regenerate the header, drop the prefix in `wiredRows()`.
- [ ] **Step 3:** `.venv/bin/python -m pytest -q` and `cd display && pio test -e native` — Expected: all pass, 36/36 display.
- [ ] **Step 4: Commit** — "bitpirate: the LED strip's power wire is DevKit 5V, in the app and on the screen".

### Task 4: Wiring tables draw bands

**Files:**
- Modify: `buspirate/web/server.py` state JSON: add `"wire_bands": wire_bands()`
- Modify: `buspirate/web/static/app.js`: `state.wireBands = data.wire_bands || {}` in loadState; `wiringCard()` — if no row in the panel has a colour, keep today's plain row; otherwise the signal cell gets class `band` and inline style `background:<fill>;color:<text>` plus `border:2px solid <outline>` when outline is a colour, or class `band--off` (dashed) when outline is `"dashed"`; keep the `.swatch` span out of banded rows
- Modify: `buspirate/web/static/app.css`: `.wiring td.band { border-radius: 4px; padding: 4px 10px; font-weight: 600 }`, `.wiring td.band--off { border: 2px dashed var(--muted) }`, spacing between rows (`border-spacing` / `border-collapse: separate`)
- Modify: `tests/ui/frontend.mjs` lines 134, 191, 785: check `.wiring td.band` style includes `background` / `#9b59d6` / count ≥ 4
- Test: `tests/test_dashboard.py` — `test_state_sends_wire_bands`: `/api/state` JSON has `wire_bands` with key `"grey"` and key `""`.

- [ ] **Step 1:** Write the Python test and edit the three frontend checks — run `pytest` on it, Expected: FAIL; run `make ui-test` if node/jsdom are available, Expected: FAIL on the band checks (if `make ui-test` cannot run here, say so in the ledger).
- [ ] **Step 2:** Implement server, JS, CSS.
- [ ] **Step 3:** `make test` and `make ui-test` — Expected: all pass.
- [ ] **Step 4:** Look at it: `make demo`, open the Bit Pirate LED strip panel, SPI panel on BP6 and I2C on v4, in dark and light theme; screenshot each. Expected: coloured bands; LED's DevKit 5V dark slate dashed; IO6 light grey.
- [ ] **Step 5: Commit** — "app: wiring tables show each wire as a band in its colour".

### Final

- Whole-branch review by a fresh reviewer; fix Critical/Important.
- Reflash the display (owner: 5V wire off, cable in the display's USB-C; check MAC b8:1f:3f:d0:ae:5c first). The DevKit firmware is unchanged.
