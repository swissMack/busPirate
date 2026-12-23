# Bit Pirate touch display Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Waveshare ESP32-S3-Touch-LCD-2 next to the ESP32 Bit Pirate shows wiring help in the BP6 loom colours (step-by-step guides, a live pin overview) and offers a one-tap HiZ, as a second Bit Pirate firmware version beside the OLED one.

**Architecture:** Three parts. (1) Display firmware, a new PlatformIO project in `display/` of this repo, Arduino + LVGL; its wiring tables are generated from the app's Python tables. It speaks a line-based text link, on a header UART to the Bit Pirate and, for standalone tests, on its own USB serial. (2) The app: a new LED wiring table, the table generator, a Mac-side link simulator, and handling of a HiZ set from the screen. (3) A new Bit Pirate firmware patch: `RemoteView` replaces `OledView` in a new `s3-devkit-touch` env and sends the link on GPIO 8/9. The DevKit is not on hand, so (1) and (2) are tested on the real display alone, and (3) gets native tests only.

**Tech Stack:** Python 3 + pytest (app), PlatformIO (Homebrew `pio`) with Arduino-ESP32 3.x, LVGL 8.4.0, GFX Library for Arduino 1.5.x, Unity native tests; `uvx --from esptool esptool` for flashing.

**Spec:** `docs/superpowers/specs/2026-11-28-bitpirate-touch-display-design.md`. Board facts: `docs/bitpirate-touch-display-board.md`.

## Global Constraints

- Loom on the dock (VOUT on VIO): IO0–IO7 = GPIO 13, 12, 11, 10, 18, 17, 16, 15 (`DOCK_GPIOS`). Colours from `BP6_CABLE`: VOUT red, IO0 orange, IO1 yellow, IO2 green, IO3 blue, IO4 purple, IO5 brown, IO6 grey, IO7 white, GND black. Never type these into C++ by hand: they reach the display only through the generated header.
- Every wire the screen names is shown as a band filled in its loom colour, carrying the IO name, the signal and the colour's name in words ("orange"). That applies to the overview, every guide step and the HiZ screen.
- The screen never shows a wire the mode does not use on this build (LED shows no CLOCK: the Mac build has WS2812 only).
- Guides exist for I2C, SPI, UART, 1-Wire, LED (the app's tables). Every other mode gets the overview only.
- The overview follows the board's live pins. If the board's mode differs from the one being guided, the board wins.
- HiZ is reachable from every screen. After a tap the screen says exactly: `HiZ — pins released. VIO is set by the dock's switch.` Never "power off".
- The Bit Pirate behaves exactly as before when no screen is connected. The OLED build (`[env:s3-devkit]`, `[env:s3-devkit-n16-r8]`) is unchanged.
- Board-to-board wiring: GND, plus Bit Pirate GPIO 8 (TX) → display RX, and display TX → Bit Pirate GPIO 9 (RX). Never 5V or 3V3 between the boards. Display-side pins are confirmed by the **printed silkscreen label** at the hardware session.
- Hardware steps happen only after the owner has approved the session plan. Collect everything in one sitting (see the memory rules on planning and batching hardware tests).

### Link protocol (my call; both ends and the simulator implement exactly this)

Text lines over a UART at 115200 8N1, each ending in `\n`, at most 200 bytes. Unknown or malformed lines are ignored. Fields are separated by `|`.

Bit Pirate → screen:
- `BP1|MODE|<mode>|<mapping>|<mapping>…`: `<mode>` is `ModeEnumMapper::toString` (`HIZ`, `I2C`, `SPI`, `UART`, `1WIRE`, `LED`, `DIO`, …). Each `<mapping>` is a `PinoutConfig` line copied unchanged, e.g. `SDA GPIO 13`.
- `BP1|CONN|USB` or `BP1|CONN|WIFI|<ip>`
- `BP1|ADAPTER|<name>|<description>|<detail>…`
- `BP1|HB`: a heartbeat every 5 s. The Bit Pirate also re-sends its current `MODE` and `CONN` every 5 s.

Screen → Bit Pirate: `BP1|HELLO` (sent at boot and every 5 s until any `BP1|` line arrives), `BP1|HIZ`.

After 12 s with no line, the screen shows "No Bit Pirate", keeps its last overview greyed out, and keeps the guides usable.

## Review Focus

1. **Touch hits the wrong button after rotation.** The screen runs landscape (320×240, rotation 1 or 3, from the IMU), and the CST816D reports portrait coordinates. A tap on HiZ must hit HiZ in all four corners, in both rotations. The tests are in Task 5 and Task 5b (on-screen corner targets).
2. **Garbage on the link:** a half line when a board is plugged in, boot noise, or a line over 200 bytes. The screen must ignore it and keep its state. Tests are in Task 3 (`test_parser_ignores_noise`, `test_parser_drops_overlong`).
3. **A mapping GPIO that is not on the loom** (JTAG scan pins, GPIO 6/7 after a terminal config). It shows as `GPIO 6 — not on the loom`, grey, never as a wrong IO. Test in Task 3 (`test_loom_unknown_gpio`).
4. **HiZ tapped while the Bit Pirate is busy** (a sniffer, an animation). It is applied when the command returns, and the screen says `HiZ requested — applied when the current command ends` until a `MODE|HIZ` arrives. Tests in Task 3 (state machine) and Task 8 (firmware queues it).
5. **Many mappings** (JTAG sends 8 `SCAN` lines, CAN 5). The overview must fit, or show a second page by swipe, without truncating a pin. Test in Task 3 (`test_overview_pages_long_lists`) and on screen in Task 6.

---

### Task 1: App — LED wiring table and dashboard panel

**Files:**
- Modify: `buspirate/boards/bitpirate_modes.py` (add `LED` after `ONEWIRE`, add to `MODES`)
- Modify: `buspirate/simulator_bitpirate_modes.py` (answer the LED mode's commands)
- Test: `tests/test_bitpirate_modes.py`

**Interfaces:**
- Produces: `bitpirate_modes.LED: CliMode` with `id="led_cli"`, `title="LED strip"`, `cli_name="led"`, `group="Buses"`, `wires` exactly:
  `((loom_pin(7), "DATA / DIN", "the strip's data input"), ("GND", "GND", "strip ground and Bit Pirate ground together"), ("5V", "5V", "from the DevKit or dock 5V pin; never VIO"))`.
  Commands: `fill <colour>`, `reset` (the names are in `LedController.cpp`; check `handleConfig` for the data-pin question and set `pins={"Data GPIO": "15"}` with its exact label).

- [ ] **Step 1: Write the failing tests**

```python
def test_led_mode_wires_use_io7_white_and_no_clock():
    from buspirate.boards.bitpirate_modes import LED, loom_pin, loom_colour
    signals = [w[0] for w in LED.wires]
    assert signals[0] == loom_pin(7) and loom_colour(loom_pin(7)) == "white"
    assert not any("CLK" in w[1] or "CLOCK" in w[1] for w in LED.wires)

def test_led_mode_listed():
    from buspirate.boards.bitpirate_modes import LED, MODES
    assert LED in MODES
```
Also a dashboard test in the style of `tests/test_dashboard_bitpirate.py`: in demo mode the LED panel is offered and its wiring JSON has 3 rows, with IO7 coloured `white`.

- [ ] **Step 2: Run, expect FAIL** — `.venv/bin/python -m pytest tests/test_bitpirate_modes.py tests/test_dashboard_bitpirate.py -q` → `ImportError: cannot import name 'LED'`.
- [ ] **Step 3: Implement** `LED` and its simulator answers, following `ONEWIRE` and `DIO`.
- [ ] **Step 4: Run** `make test` → all pass.
- [ ] **Step 5: Commit** `git commit -m "bitpirate: LED strip mode with its loom wiring"`

---

### Task 2: Wiring-table generator

**Files:**
- Create: `scripts/gen_display_tables.py`
- Create (generated, committed): `display/src/generated/WiringTables.h`
- Test: `tests/test_display_tables.py`

**Interfaces:**
- Consumes: `BP6_CABLE`, `DOCK_GPIOS`, `VOUT_PIN`, `loom_colour`, `BOARD.wiring`/`panels` (i2c, spi, uart), `ONEWIRE.wires`, `LED.wires` (Task 1).
- Produces: `gen_display_tables.render() -> str` (the header text). `python scripts/gen_display_tables.py` writes the file. C++ contents, in `namespace wiring`:
  - `struct Colour { const char* name; uint32_t rgb; uint32_t text; uint32_t outline; };`
  - `struct LoomWire { const char* io; int gpio; Colour colour; };`: `LOOM[10]`, IO0..IO7 then `GND` (gpio -1) and `VOUT` (gpio -2).
  - `struct Step { const char* io; const char* target; const char* note; };`
  - `struct Guide { const char* mode; const char* title; const Step* steps; uint8_t count; };`: `GUIDES[]` keyed by the firmware mode name (`I2C`, `SPI`, `UART`, `1WIRE`, `LED`), steps in table order, GND first.
  - `constexpr const char* HIDDEN[][2] = {{"LED", "CLOCK"}};`: mapping signals the screen hides per mode.
- Colour values (my call): red `0xE53935`, orange `0xFB8C00`, yellow `0xFDD835`, green `0x43A047`, blue `0x1E88E5`, purple `0x8E24AA`, brown `0x795548`, grey `0x9E9E9E`, white `0xFAFAFA`, black `0x000000`. `text` is black when relative luminance > 0.45, else white. `outline` is `0x9E9E9E` for black, brown, blue and purple (dark on the dark background `0x101418`), else `0x000000`.

- [ ] **Step 1: Write the failing tests**

```python
def test_generated_header_is_fresh():
    from scripts.gen_display_tables import render
    assert HEADER.read_text() == render(), "run: python scripts/gen_display_tables.py"

def test_loom_matches_app():
    text = render()
    for n, gpio in enumerate(DOCK_GPIOS):
        assert f'{{"IO{n}", {gpio}, {{"{BP6_CABLE[f"IO{n}"]}"' in text

def test_guides_cover_five_modes_and_no_led_clock():
    text = render()
    for mode in ("I2C", "SPI", "UART", "1WIRE", "LED"):
        assert f'"{mode}"' in text
    assert '{"LED", "CLOCK"}' in text

def test_text_colour_readable():
    from scripts.gen_display_tables import text_colour
    assert text_colour(0xFDD835) == 0x000000 and text_colour(0x000000) == 0xFFFFFF
```
- [ ] **Step 2: Run, expect FAIL** (module missing).
- [ ] **Step 3: Implement** `render()`, `text_colour(rgb: int) -> int` and `main()`; generate the header.
- [ ] **Step 4: Run** `make test` → pass.
- [ ] **Step 5: Commit** `git commit -m "display: wiring tables generated from the app"`

---

### Task 3: Display core logic (pure C++, native tests)

**Files:**
- Create: `display/platformio.ini` (envs `waveshare-lcd2` and `native`), `display/src/core/LinkParser.{h,cpp}`, `display/src/core/LoomMap.{h,cpp}`, `display/src/core/ScreenState.{h,cpp}`
- Test: `display/test/test_core/test_core.cpp`

**Interfaces:**
- Consumes: `wiring::` from Task 2.
- Produces:
  - `struct LinkMsg { enum Kind { Mode, Conn, Adapter, Heartbeat } kind; std::vector<std::string> fields; };`
  - `class LinkParser { public: std::optional<LinkMsg> feed(char c); };` assembles lines; drops lines over 200 bytes and lines not starting with `BP1|`.
  - `struct PinRow { std::string signal; int gpio; const wiring::LoomWire* wire; /* null = not on loom */ };`
  - `std::vector<PinRow> mapPins(const std::string& mode, const std::vector<std::string>& mappings);` parses `<SIGNAL> GPIO <n>`, applies `HIDDEN`, and keeps the firmware's order.
  - `class ScreenState`, with screens `Pick, Guide, Overview, HizDone, HizPending, NoLink, Adapter, Splash`. Methods: `void onMsg(const LinkMsg&, uint32_t nowMs)`, `void tick(uint32_t nowMs)`, `void pickMode(const char* mode)`, `void next()`, `void back()`, `bool tapHiz()` (returns true when `BP1|HIZ` must be sent), and accessors `screen()`, `guideStep()`, `overviewPage()`, `overviewPages()`. Overview: 10 rows per page (8 IO + GND + VOUT, or the mapping rows if there are more).

- [ ] **Step 1: Write the failing tests** (Unity), at least:
  - `test_parser_mode_line`: `BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12\n` → `Mode`, with fields `{"I2C","SDA GPIO 13","SCL GPIO 12"}`.
  - `test_parser_ignores_noise`: `\x00\xffgarbage\nBP1|HB\n` → one `Heartbeat` only.
  - `test_parser_drops_overlong`: 250 bytes and then `\n` → nothing; the next good line still parses.
  - `test_loom_maps_gpio13_to_io0_orange`.
  - `test_loom_unknown_gpio`: `SCAN GPIO 6` → `wire == nullptr`.
  - `test_led_hides_clock`: `LED` + `{"DATA GPIO 15","CLOCK GPIO 16"}` → one row, IO7.
  - `test_board_wins_over_guide`: `pickMode("SPI")`, then a `MODE|I2C` message → `screen()==Overview` showing I2C.
  - `test_hiz_from_every_screen`: for each screen, `tapHiz()` returns true and the screen becomes `HizPending`; a following `MODE|HIZ` gives `HizDone`.
  - `test_link_lost_after_12s`: no message for 12 000 ms → `NoLink`; a message → back to the previous screen.
  - `test_overview_pages_long_lists`: 12 mapping rows → `overviewPages()==2`, and no row lost.
  - `test_guide_steps_from_tables`: `pickMode("I2C")` → step 0 is GND; `next()` walks every step, and after the last one comes `Overview`.
- [ ] **Step 2: Run, expect FAIL** — `cd display && pio test -e native` → compile errors.
- [ ] **Step 3: Implement** the three units. No Arduino or LVGL includes in `core/`.
- [ ] **Step 4: Run** `pio test -e native` → all pass.
- [ ] **Step 5: Commit** `git commit -m "display: link parser, loom map and screen state"`

---

### Task 4: Bring-up on the real display (back up the factory firmware first)

**Files:**
- Modify: `display/platformio.ini` (`[env:waveshare-lcd2]`: board `esp32-s3-devkitc-1`, 16 MB flash, OPI/QSPI PSRAM per the factory partition table, `lib_deps` lvgl 8.4.0 and GFX Library for Arduino 1.5.x)
- Create: `display/src/hw/Board.{h,cpp}` (pins from `docs/bitpirate-touch-display-board.md`: LCD SCLK 39, MOSI 38, MISO 40, DC 42, CS 45, BL 1 (PWM); touch SDA 48, SCL 47, address 0x15), `display/src/hw/Touch.{h,cpp}` (CST816D: finger count in register 0x02, X/Y in 0x03–0x06, gesture in 0x01), `display/src/main.cpp`, `display/lv_conf.h`
- Create: `display/README.md` (build, flash, restore the factory image)

**Interfaces:**
- Produces: `void board::begin();` and `bool touch::read(int& x, int& y);` (screen coordinates after the rotation mapping), plus `touch::Gesture touch::gesture();` (`None, SwipeLeft, SwipeRight`). LVGL display 320×240 (rotation 1), with an input device fed by `touch::read`.

- [ ] **Step 1 (hardware, owner present):** back up the factory firmware: `uvx --from esptool esptool --port /dev/cu.usbmodem101 read-flash 0 0x1000000 ~/Documents/Waveshare-LCD2-factory-16MB.bin`. Expected: 16 777 216 bytes. Do not flash before this file exists.
- [ ] **Step 2: Bring-up sketch:** fill the screen with the 10 loom-colour bands from `wiring::LOOM`, and print `x,y` of each touch on USB serial.
- [ ] **Step 3: Build and flash:** `cd display && pio run -e waveshare-lcd2 -t upload --upload-port /dev/cu.usbmodem101`. Expected: 10 bands visible. Touching each corner prints coordinates near (0,0), (319,0), (0,239), (319,239). If they are mirrored or swapped, fix the mapping in `touch::read`, not in LVGL.
- [ ] **Step 4: Commit** `git commit -m "display: board bring-up, touch mapped to landscape"`

---

### Task 5: Screens and touch (LVGL)

**Files:**
- Create: `display/src/ui/Theme.{h,cpp}` (`lv_obj_t* wireBand(lv_obj_t* parent, const wiring::LoomWire&, const char* signal, bool used)`), `display/src/ui/Screens.{h,cpp}` (one builder per `ScreenState` screen, redrawn from `ScreenState` when it changes)
- Modify: `display/src/main.cpp`

**Interfaces:**
- Consumes: `ScreenState` (Task 3), `touch::` (Task 4).
- Produces: `void ui::render(const ScreenState&);` and tap callbacks that call `pickMode/next/back/tapHiz`. A swipe left or right calls `next()`/`back()` on a guide and changes the page on the overview.

Layout (my call): a top bar with the title on the left and a red **HiZ** button (at least 64×44 px) top right on every screen. Tap targets at least 48×44 px. Guide step: one wide band (`████ ORANGE ████`), then `IO0 → SDA on the target` and the note, then `[back] [done →]`. Overview: two columns of five bands, unused IOs drawn at 35 % opacity with no signal. HizDone and HizPending: full-screen text with the exact strings from the Global Constraints and Review Focus 4.

- [ ] **Step 1:** in a temporary debug build (`-DUI_CORNERS`), draw 44×44 targets in all four corners and the centre that turn green when tapped (Review Focus 1). Owner taps each: all 5 turn green.
- [ ] **Step 2:** implement `wireBand` with the colour's `rgb`, `text` and `outline`, and the screens.
- [ ] **Step 3: Build** `pio run -e waveshare-lcd2` → OK; `pio test -e native` → still passing.
- [ ] **Step 4: Commit** `git commit -m "display: screens in loom colours, touch and swipe"`

---

### Task 5b: Auto-rotate with the QMI8658 (owner, 2026-12-17)

**Files:**
- Create: `display/src/core/Orientation.{h,cpp}` (pure; native tests), `display/src/hw/Imu.{h,cpp}` (QMI8658 at I2C 0x6B on the touch bus, SDA 48 / SCL 47: one shared `Wire`, never two)
- Modify: `display/src/main.cpp`, `display/src/hw/Touch.cpp` (the rotation now comes from `Orientation`)
- Test: `display/test/test_core/test_core.cpp`

**Interfaces:**
- Produces: `class Orientation { public: enum Rot { Landscape = 1, LandscapeFlipped = 3 }; Rot update(float ax, float ay, float az, uint32_t nowMs); Rot current() const; };` and `bool imu::readAccel(float& ax, float& ay, float& az);` (in g). `touch::setRotation(Orientation::Rot)` maps the touch coordinates to match.
- Rules (my call): landscape only, the right way up or turned round 180°. Portrait would need a second layout of every screen, so it is left out. The screen turns only when the tilt along the long axis is past ±0.5 g for 1 s without a break. When the board lies flat (|az| > 0.85 g) it keeps its last rotation. If no IMU answers, the screen stays at rotation 1.

- [ ] **Step 1: Write the failing native tests:**
  - `test_orientation_flips_after_1s`: ax = -0.9 g for 999 ms → still `Landscape`; at 1000 ms → `LandscapeFlipped`.
  - `test_orientation_ignores_wobble`: ax alternating ±0.9 g every 300 ms for 5 s → no change.
  - `test_orientation_flat_keeps_last`: az = 1.0 g → keeps the current rotation.
- [ ] **Step 2: Run** `pio test -e native` → FAIL. **Step 3: Implement.** **Step 4:** native tests pass.
- [ ] **Step 5 (hardware, same sitting as Task 5):** turn the board round → the screen flips within about 1 s. Run the `-DUI_CORNERS` check again in the flipped position: all 5 targets turn green. Lay it flat → no change.
- [ ] **Step 6: Commit** `git commit -m "display: turn the screen round with the board (QMI8658)"`

---

### Task 6: Link transport on the display + Mac-side simulator

**Files:**
- Create: `display/src/hw/Link.{h,cpp}`, which reads `Serial` (USB) **and** `Serial1` (header UART, pins `LINK_RX`/`LINK_TX` from build flags, defaults set at the hardware session), feeds one `LinkParser` per port, and writes `BP1|HELLO`/`BP1|HIZ` to both.
- Create: `scripts/display_sim.py`, a CLI. `python scripts/display_sim.py --port /dev/cu.usbmodem101` then commands: `mode I2C`, `mode SPI`, … (each sends the **dock default pins** for that mode, as `PinoutTransformer` would), `raw <line>`, `conn usb`, `conn wifi 192.168.1.50`, `adapter <name>`, `silent` (stops heartbeats), `noise` (sends 64 random bytes). It prints every line the screen sends.
- Test: `tests/test_display_sim.py`

**Interfaces:**
- Produces: `display_sim.mode_line(mode: str) -> str`, e.g. `mode_line("I2C") == "BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"`, `mode_line("LED") == "BP1|MODE|LED|DATA GPIO 15|CLOCK GPIO 16"`. Dock defaults for SPI and 1-Wire come from `docs/bitpirate.md` ("dock-pins" table); for UART, TX 18 and RX 17.

- [ ] **Step 1: Write failing tests** for `mode_line` (I2C, SPI, UART, 1WIRE, LED, JTAG with 8 `SCAN GPIO` lines) and `heartbeat() == "BP1|HB"`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `make test` → pass.
- [ ] **Step 5 (hardware, standalone session, owner present):** flash, run the simulator, and check against `docs/bitpirate-touch-display-board.md` §standalone checklist (write it in this step):
  - each of `mode I2C/SPI/UART/1WIRE/LED` → the overview matches the dashboard's wiring panel for that mode
  - every guide walks all steps by tap and by swipe
  - `mode CAN` / `raw BP1|MODE|JTAG|…` → overview only, with pages
  - HiZ from Pick, Guide, Overview and Adapter → the simulator prints `BP1|HIZ`; then `mode HIZ` → the HizDone text
  - `silent` for 12 s → "No Bit Pirate"; `mode I2C` → back
  - `noise` → no change on screen
  - screen powered first, then the simulator started → it receives `BP1|HELLO`
- [ ] **Step 6: Commit** `git commit -m "display: USB and header link, Mac simulator"`

---

### Task 7: App — HiZ set from the screen

**Files:**
- Modify: `buspirate/bitpirate/cli.py` (`CliTransport.command`), `buspirate/bitpirate/device.py`, `buspirate/exceptions.py`
- Modify: `buspirate/simulator_bitpirate.py` (a `screen_hiz()` hook that switches the simulated board to HIZ and queues `"\r\nHIZ> "`)
- Test: `tests/test_bitpirate_driver.py`, `tests/test_dashboard_bitpirate.py`

**Interfaces:**
- Produces: `class HizFromScreenError(ModeError)` with the message `Bit Pirate set to HiZ from its screen. Run the action again.` Before `flush_input`, `CliTransport.command` reads what is already waiting. If that contains `HIZ> ` while `self.mode` is not `HIZ`, it sets `self.mode = "HIZ"` and raises `HizFromScreenError` without sending the line. `BitPirate` catches nothing here: `_mode` is cleared by a new `BitPirate._on_screen_hiz()`, which the transport calls through `link` (just as `_notify` is called). The next action enters its mode normally.

- [ ] **Step 1: Write the failing tests:**
  - `test_screen_hiz_drops_mode_and_next_action_reenters`: open `i2c()`, `sim.screen_hiz()`, then an I2C scan raises `HizFromScreenError`; `bp.mode is None`; a second `i2c()` succeeds.
  - `test_screen_hiz_idle_in_hiz_is_harmless`: in HIZ, `screen_hiz()`, then `m hiz` runs normally.
  - Dashboard: after `screen_hiz()`, the next action's JSON error text contains `set to HiZ from its screen`; the action after that succeeds.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4:** `make test` → pass.
- [ ] **Step 5: Commit** `git commit -m "bitpirate: notice a HiZ set from the touch screen"`

---

### Task 8: Bit Pirate firmware patch — RemoteView and `s3-devkit-touch`

**Files** (firmware tree `~/Documents/GitHub/ESP32-Bit-Pirate-lcd`, new branch `touch` off `oled` 03c994ec):
- Create: `src/Transformers/RemoteLinkTransformer.{h,cpp}` (pure: builds the protocol lines, parses `HELLO`/`HIZ`)
- Create: `src/Boards/Common/Views/RemoteView.{h,cpp}` (`NoScreenDeviceView` subclass; `HardwareSerial` UART1 on `REMOTE_TX_PIN`/`REMOTE_RX_PIN` at 115200; a low-priority task sends the heartbeat and re-sends every 5 s and reads input)
- Modify: `src/Boards/S3DevKit/S3DevKitBoard.h` (`#ifdef REMOTE_TX_PIN` → `CompositeDeviceView{ledView, remoteView}`, as is done for the OLED)
- Modify: `src/Dispatchers/ActionDispatcher.cpp` (`run()`: between terminal lines, if `RemoteView::takeHizRequest()` returns true, `setCurrentMode(ModeEnum::HIZ)` and print the normal prompt. A request made during a long command waits for the next pass of `run()`.)
- Modify: `platformio.ini` (new `[env:s3-devkit-touch]` = `s3-devkit-n16-r8` flags with `-DREMOTE_TX_PIN=8 -DREMOTE_RX_PIN=9` instead of the `OLED_*` flags)
- Test: `test/Transformers/test_RemoteLinkTransformer.cpp`; in busPirate: `firmware/bitpirate-1.8-touch.patch` and `tests/test_bitpirate_touch_patch.py`

**Interfaces:**
- Produces: `std::string RemoteLinkTransformer::mode(const PinoutConfig&)`, `conn(TerminalTypeEnum, const std::string& info)`, `adapter(name, description, details)`, `heartbeat()`; and `enum class RemoteRequest { None, Hello, Hiz }; RemoteRequest parse(const std::string& line)`. These lines must be identical to `display_sim.mode_line` for the same pins: that is a shared fixture string in both test suites.

- [ ] **Step 1: Write the failing native tests:** `mode()` for I2C with pins 13/12 → `BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12`; `parse("BP1|HIZ")==Hiz`; `parse("junk")==None`; a mode line over 200 bytes is truncated to whole mappings.
- [ ] **Step 2: Run** `pio test -e native-tests` → FAIL. **Step 3: Implement.** **Step 4:** native tests pass (the 675+ existing ones too); `pio run -e s3-devkit-touch` and `pio run -e s3-devkit-n16-r8` both build.
- [ ] **Step 5:** export `firmware/bitpirate-1.8-touch.patch` (applies after `oled`), and add `tests/test_bitpirate_touch_patch.py`: the patch adds `-DREMOTE_TX_PIN=8`, `-DREMOTE_RX_PIN=9`, and leaves `[env:s3-devkit]`'s `OLED_*` flags in place.
- [ ] **Step 6: Commit** (in both repos) `git commit -m "firmware: touch-screen build sends the screen link on GPIO 8/9"`

---

### Task 9: Docs

**Files:**
- Modify: `docs/bitpirate.md` (new section "Touch screen (second version, local patch)": install order, `s3-devkit-touch`, wiring table GND / GPIO 8 → display RX / GPIO 9 ← display TX, with the display pins by silkscreen label; "never 5V/3V3 between the boards")
- Modify: `docs/bitpirate-touch-display-board.md` (link pins chosen, standalone checklist results)

- [ ] **Step 1:** write both. **Step 2:** `make test` → pass (doc viewer tests). **Step 3: Commit** `git commit -m "docs: Bit Pirate touch screen"`

Hardware check with the DevKit (spec §Testing) is a later session, once the DevKit is back.
