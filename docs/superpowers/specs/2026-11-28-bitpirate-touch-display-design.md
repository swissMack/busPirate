# Bit Pirate touch display — design

Date: 2026-11-28, updated 2026-12-17 (board arrived). Status: draft for owner approval.

## Intent

The ESP32 Bit Pirate (DevKit in the AndreiVladescu dock, driven through the
Bus Pirate 6 loom) gets a colour touch screen in place of the 16x2 status LCD
(`firmware/bitpirate-1.8-lcd.patch`), as a **second firmware version** next to
the 2.42" OLED one (`firmware/bitpirate-1.8-oled.patch`, PR #54). The owner wants a screen like the Bus
Pirate 6's, or better: wiring help in the loom's own colours, so wiring a
target never means looking things up. It **supplements the app, it does not
replace it**: the app (and the board's terminal) still choose modes and do the
work; the screen guides wiring and offers one safety control, HiZ.

The hardware is the **Waveshare ESP32-S3-Touch-LCD-2** (ordered 2026-11-28,
due 10–17 Dec): its own ESP32-S3R8 (16 MB flash, 8 MB PSRAM), 2.0" 240x320
IPS with an ST7789 (Waveshare also says ST7789T3), CST816D capacitive touch
on I2C, its own USB-C, 22 GPIOs on a header. Docs:
https://docs.waveshare.com/ESP32-S3-Touch-LCD-2. Arrived 2026-12-17; what the
board on the bench actually is (chip, memory, on-board GPIOs, factory
firmware) is in `docs/bitpirate-touch-display-board.md`.

## Goals

1. **Guided wiring.** On the screen, pick a mode and get its wires one step at
   a time: loom colour, loom IO number, and where it goes on the target
   (e.g. "■ orange — IO0 → SDA"). GND and power are steps too.
2. **Follow the board.** When the app or terminal enters a mode, the screen
   switches to that mode's overview by itself.
3. **Overview like the BP6, with colours.** All 8 loom pins (IO0–IO7) plus
   GND/VOUT, each with its loom colour and its signal in the current mode;
   unused pins greyed out.
4. **HiZ from the screen.** One tap, from any screen, puts the Bit Pirate in
   HiZ. The app notices and stays consistent.
5. Replace the status screen: start-up, connection (USB / WiFi + IP) and
   adapter screens carry over from the 16x2 LCD / OLED.
6. **Two Bit Pirate versions** (owner, 2026-12-17): the OLED build stays as
   it is; the touch-screen build is a separate build of the same firmware.
   Both run on the **same bench DevKit** (N16R8, on the dock with the BP6
   loom): it is flashed with one or the other as needed.

## Non-goals

- **No per-pin voltages.** The dock's TXS0108E level shifters sit between the
  loom and the ESP32, so it cannot measure the target side; the pins are also
  busy as bus pins. A loom-side ADC add-on is a possible later project.
- **No mode switching from the screen** other than HiZ. Picking a mode on the
  screen only shows its wiring guide; the app stays in charge of modes.
- **No power switching.** VIO is the dock's slide switch, not firmware. The
  HiZ screen says "pins released", never "power off".
- No WiFi/BLE link between the boards.
- No doing bus work from the screen (no scan results etc.).

## Anti-goals (a failure even if it works)

- The screen and the app disagree about the wiring. The step-by-step guides
  come from the app's tables; the overview shows the pins the board really
  uses (see Screens).
- A HiZ tap leaves the app believing it is still in a mode and failing
  confusingly.
- The screen implies a wire that the mode does not use (the 16x2 LCD's
  "CLOC IO6" on a 3-wire LED strip is the lesson; see PR #53).
- The Bit Pirate's own behaviour depends on the screen being present.

## Constraints

- Loom on the dock (red VOUT on VIO): IO0–IO7 = GPIO 13, 12, 11, 10, 18, 17,
  16, 15. Colours: VOUT red, IO0 orange, IO1 yellow, IO2 green, IO3 blue,
  IO4 purple, IO5 brown, IO6 grey, IO7 white, GND black
  (`buspirate/boards/bitpirate_modes.py`, `buspirate/boards/bp6.py`).
- The wiring tables of record are the app's: `buspirate/boards/bitpirate.py`
  (`panels.*.wiring`, built with `_loom`) and `bitpirate_modes.py`.
- Link pins on the Bit Pirate: DevKit **GPIO 8 and 9**, the same pins the
  OLED build uses for its I2C (`OLED_SDA_PIN=8`, `OLED_SCL_PIN=9` in
  `[env:s3-devkit]`). Already in the s3-devkit protected pins, so no mode can
  claim them. Not on the loom. Two versions on the same pins means the
  OLED build is untouched and the touch build is a new PlatformIO env
  (`s3-devkit-touch`, my call) added by a new patch on top of the stack,
  based on `[env:s3-devkit-n16-r8]` (the bench board, owner 2026-12-17).
- Both boards are 3.3 V logic: wire directly. **Each board has its own USB-C
  power; no 5V/3V3 between them, only GND.**
- Bit Pirate firmware is v1.8 + the local patch stack in `firmware/`
  (mode-led, dock-pins, webui-start, lcd, bridge-raw, oled), built with Homebrew
  `pio`, flashed app-only over the UART port (`docs/bitpirate.md`).
- The app re-enters a mode itself and tracks `BitPirate._mode`
  (`buspirate/bitpirate/device.py`); it raises if already in a mode.
- Firmware build on this Mac compiles only WS2812 LED support (no
  `ENABLE_FASTLED_PROTOCOL_SWITCHES`): LED mode is a 3-wire strip.

## Architecture

```mermaid
flowchart LR
    subgraph Mac
        APP["Bus Pirate app<br/>(dashboard / MCP / CLI)"]
    end

    subgraph BP["Bit Pirate (DevKit + dock)"]
        FW["Bit Pirate firmware v1.8<br/>+ patches"]
        RV["Remote display view<br/>(replaces LcdView)"]
        FW -- "mode + pins" --> RV
    end

    subgraph DISP["Waveshare ESP32-S3-Touch-LCD-2"]
        DFW["Display firmware (new)"]
        TBL["Wiring tables<br/>generated from the app"]
        UI["Screens: pick mode,<br/>wire it step by step,<br/>overview, HiZ"]
        TBL --> DFW --> UI
    end

    LOOM["BP6 loom → target"]

    APP -- "USB serial: modes, commands" --> FW
    FW -- "HIZ> prompt seen" --> APP
    RV -- "GPIO 8 TX → RX:<br/>mode, pins, connection" --> DFW
    DFW -- "TX → GPIO 9 RX:<br/>HELLO, HIZ" --> FW
    FW --- LOOM
    USB1(["USB-C power"]) -.-> BP
    USB2(["USB-C power"]) -.-> DISP
```

Wiring between the boards:

| Bit Pirate (DevKit) | Display board | Carries |
|---|---|---|
| GPIO 8 (TX) | a free GPIO as RX | mode, pins, connection → screen |
| GPIO 9 (RX) | a free GPIO as TX | HELLO, HIZ → Bit Pirate |
| G | GND | common ground |

Display-side link pins: two of the camera GPIOs (2, 4, 6–17, 21), free
because no camera is fitted, that reach the 22-pin header. Which ones reach
the header is read off the board's silkscreen at the hardware session, and
every wire is confirmed by its **printed label**, not its colour (the OLED's
reversed-supply lesson). The display board's USB-C is also its flash and
debug port.

## Approaches considered

- **A. Screen follows, touch is guidance only.** One wire. Simplest, no clash
  with the app, but no control from the screen.
- **B. Screen can switch modes.** Two wires; the app must follow mode changes
  it did not make. Most work, and two places can change the mode.
- **WiFi between the boards** (no wire): harder to set up and competes with
  the Bit Pirate's own WiFi. Dropped.

- **OLED and touch screen on the same build** (switch at build or run
  time) or **both at once** on different pins: dropped. Owner, 2026-12-17:
  two separate versions, one per DevKit.

**Picked: A plus one control, HiZ** (owner, 2026-11-28). Two wires so the
screen can send HiZ; everything else as A. Mode switching from the screen can
be added later without redoing this.

## The parts, as decided

### Screens

```
┌ Pick a mode ─────────────┐   ┌ I2C — wire 1 of 4 ───────┐
│  [ I2C ]   [ SPI  ]      │   │  ■ orange   IO0 → SDA     │
│  [ UART]   [1-WIRE]      │   │  data, both directions    │
│  [ LED ]   [ DIO  ]      │   │                           │
│  [ more… ]         [HiZ] │   │  [back]  [HiZ]  [done →]  │
└──────────────────────────┘   └───────────────────────────┘
┌ I2C ──────────────── [HiZ]┐
│ ■ IO0 SDA    ■ IO1 SCL    │
│ □ IO2        □ IO3        │   all 8 loom pins in loom colours,
│ □ IO4        □ IO5        │   unused ones grey; GND and VOUT
│ □ IO6        □ IO7        │   shown with their wires
│ ■ GND        ■ VOUT (VIO) │
└───────────────────────────┘
```

- **Loom colours everywhere, like the BP6 screen** (owner, 2026-12-17):
  every time the screen names a wire (IO0–IO7, GND, VOUT), it shows it as a
  band filled in that wire's loom colour with the IO name and signal on it,
  the way the BP6 colours its pin labels, plus the colour's name in words
  ("orange") for anyone who struggles with colours. Applies to the overview,
  every guide step and the HiZ screen. Dark colours (black GND, brown, blue,
  purple) and light ones (white, yellow, grey) each get the text colour and
  outline that keep them readable on the screen's background. The colours
  come from the same table as the app's (`bp6.py` loom colours), generated in.
- **Turns with the board** (owner, 2026-12-17): the on-board QMI8658
  accelerometer turns the screen (and its touch) round 180° when the board is
  turned round, e.g. propped on the hat versus lying on the bench. Landscape
  only; portrait would need a second layout. Without the IMU it stays put.
- **Pick a mode** lists the modes that have wiring tables in the app:
  I2C, SPI, UART, 1-Wire and LED (owner, 2026-12-17). Other modes get the
  overview only.
- **Wire it**: one wire per step, from the app's table row: colour swatch,
  loom pin, target pin, the row's note. GND and VIO rows are steps. Done after
  the last step goes to the overview.
- **Overview** follows the board's actual mode **and its live pins** (owner,
  2026-12-17): the firmware already produces them on each mode change
  (`PinoutTransformer` lines such as `SDA GPIO 13`); the link sends them, and
  the screen maps GPIO → loom IO and colour. That keeps it right when pins
  were changed in the terminal, and gives every firmware mode (CAN, IR, 2WIRE
  …) an overview, not only the ones the app has tables for. Lines for pins the
  mode does not use on this build (e.g. LED's `CLOCK`) are filtered out per
  mode. If the board's mode differs from the one being guided, the board wins
  and the screen switches.
- **HiZ** is reachable from every screen. After the tap: "HiZ — pins
  released. VIO is set by the dock's switch."
- **Connection / start-up / adapter** screens: what the 16x2 LCD shows today,
  larger.
- **LED mode** shows the 3-wire strip: DATA → IO7 (white), GND, 5V from the
  DevKit/dock 5V pin; never the clock pin.

### Bit Pirate firmware (new patch on top of the stack)

- A remote display view in place of `LcdView` on the s3-devkit builds: same
  hooks (`welcome`, `show(PinoutConfig)`, `adapterMode`, splash), sending them
  over a UART on GPIO 8/9 instead of drawing on the LCD.
- Receives `HELLO` (re-send current state, so the screen can be powered up
  in any order) and `HIZ`.
- `HIZ` switches the firmware to HiZ the same way the `m hiz` command does,
  and prints the normal `HIZ>` prompt on the terminal.
- Without a screen connected, nothing changes in the Bit Pirate's behaviour.

### App

- **New LED wiring panel** for the Bit Pirate (owner, 2026-12-17): the app
  has none today. Same `_loom` style as the others: DATA → IO7 (white), GND,
  5 V from the DevKit/dock 5 V pin, no clock. It is the source of the
  screen's LED guide, and it shows in the dashboard.
- When a reply shows the `HIZ>` prompt while the app believes it is in a
  mode, it drops that mode (as closing it would), and the dashboard / MCP say
  "Bit Pirate set to HiZ from its screen". The next action re-enters its mode
  normally. **My call:** the app learns of a screen HiZ on its next action
  (it flushes input before each command, so an idle `HIZ>` is not seen
  earlier); noticing it the moment it is tapped would need a background
  serial reader, a much larger change.

### Wiring tables on the screen

- Generated from the app's tables by a script in this repo, into a source file
  the display firmware compiles in. Regenerated whenever the tables change, and
  a test fails if the generated file is stale.

## Left to the builder

- Display firmware stack. **My call:** Arduino-ESP32 3.x + LVGL 8.4 +
  Arduino_GFX 1.5 under PlatformIO (Homebrew `pio`), the versions Waveshare's
  examples are tested with; the factory firmware is the same Arduino core.
- The link protocol: line-based text at a fixed baud is the expectation;
  message names, versioning and framing are the builder's.
- Exactly how the firmware performs HiZ when a long-running command is busy
  (an animation, a sniffer): it must not corrupt state; applying it as soon as
  the command returns is acceptable if stated on the screen.
- Where the display firmware lives (a folder in this repo is the expectation)
  and its build/flash instructions.
- Touch calibration, rotation, fonts, colour values for the swatches.

## Testing

- Unit tests: firmware native tests for the remote view's messages and the
  HIZ handling; app tests for the dropped-mode path; display firmware tests
  for parsing and the generated tables.
- **Standalone first** (owner, 2026-12-17: the DevKit is not on hand, only
  the display board). The display firmware also accepts the link protocol on
  its own USB serial, so a script in this repo can play the Bit Pirate from
  the Mac: send mode/pin/connection messages and print what the screen sends
  back (HELLO, HIZ). Everything on the screen (every mode's guide and
  overview, unknown modes, HiZ from every screen, power-up order, lost link)
  is tested this way on the real display. The Bit Pirate patch and the app
  changes get native/unit tests only until the DevKit is back.
- **Build order follows from that:** display firmware + generated tables +
  the Mac-side simulator first; then the app's LED panel and HiZ handling;
  the Bit Pirate firmware patch last, ready for the DevKit.
- Hardware, once the DevKit is back: each mode entered from the app shows its
  overview; the guide for I2C/SPI/UART/1-Wire/LED matches the app's wiring
  panel; HiZ tap → terminal shows `HIZ>` → the app's next action works;
  power-up order either way; Bit Pirate runs normally with the screen
  unplugged.
