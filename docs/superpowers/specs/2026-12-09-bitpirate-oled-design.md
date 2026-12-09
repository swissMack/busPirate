# Bit Pirate 2.42" OLED status screen — design

## Intent

Try a 2.42" monochrome OLED on the ESP32 Bit Pirate in place of the 16x2 LCD
(`firmware/bitpirate-1.8-lcd.patch`), as an **alternative to the Waveshare
ESP32-S3-Touch-LCD-2** (see `2026-11-28-bitpirate-touch-display-design.md`,
board not yet arrived). The owner will compare the two and keep one. The OLED
only has to be **glanceable**: show what the board is doing and how the loom is
wired for the current mode. No buttons, no touch, no input of any kind.

## Hardware (from the photo, `docs/bitpirate-wiki/images/IMG_6860.jpeg`)

- Board silkscreen "2.42OLED-IIC VER:1.1", panel FPC "NFP1309" → **SSD1309,
  128x64, I2C only**.
- Two 4-pin headers (top and side), both GND / VDD / SCL / SDA, wired in
  parallel. Not UART. Use one.
- Address jumper fitted on **0X78** (8-bit) = **0x3C** 7-bit; the alternative is
  0X7A = 0x3D.
- D1 and D2 are bridged with 0 Ω (owner checked) → the panel **ACKs**, so an
  I2C scan finds it and the firmware can detect it.
- Onboard regulator/boost; powered from **3V3**, so any onboard pull-ups pull
  to 3.3 V.

Wiring (same pins as the LCD):

| OLED | DevKit |
|---|---|
| GND | G |
| VDD | 3V3 (not 5V, not VIO) |
| SCL | GPIO 9 |
| SDA | GPIO 8 |

## Goals

1. **Follow the board.** When the app or terminal enters a mode, the OLED shows
   that mode's wiring overview by itself.
2. **Wiring overview, mono.** For the current mode: each used loom pin with its
   loom colour as a word, its IO number and its signal, plus GND and VOUT/VIO.
3. Carry over the LCD's start-up, connection (USB / WiFi + IP) and adapter
   screens.
4. Board behaves exactly the same with the OLED unplugged.

## Non-goals

- No buttons, guided step-by-step wiring or HiZ from the screen (those were
  touch-display goals; out of scope here).
- No graphics beyond text; no animation.
- No per-pin voltages, no power switching (same reasons as the touch design).
- Not a decision between OLED and Waveshare — this only makes the comparison
  possible.

## Anti-goals

- The OLED and the app disagree about the wiring (colours or IO numbers).
- The OLED shows a wire the mode does not use (PR #53 lesson: no CLK on a
  3-wire LED strip).
- A missing or faulty OLED slows or blocks the firmware.

## Approaches

- **A. I2C on GPIO 8/9, own small SSD1309 driver reusing the LCD's bit-banged
  I2C (internal pull-ups, retries). — chosen.** Proven on these pins; 2 wires.
- B. SPI — ruled out: the board is I2C-only.
- C. U8g2 library — rejected: large dependency with its own I2C handling, which
  would bypass the pull-up/retry fixes that made the LCD work.

## The parts, as decided

- **Driver:** `Ssd1309` alongside `Lcd1602` in `src/Boards/Common/Views/`,
  sharing the bit-banged I2C primitives (extract them rather than copy). Probe
  0x3C then 0x3D; not found → the view does nothing.
- **View:** `OledView` replaces `LcdView` in the S3 DevKit board's
  `CompositeDeviceView`, same mutex pattern. 128x64 with a 6x8 font = 21
  columns x 8 rows, so a whole screen fits at once (no 3 s paging, unless a mode
  needs more than 8 rows).
- **Screens** (builder's call on exact layout), e.g.:

  ```
  I2C              USB
  IO0 <colour>  SDA
  IO1 <colour>  SCL
  GND black
  VIO red   (dock switch)
  ```

- **Loom colours** must be the app's (PR #52 tables), not retyped by guess.
- **Patch:** new `firmware/bitpirate-1.8-oled.patch` on top of the existing
  stack; the LCD patch stays in the repo so the owner can switch back.

## Left to the builder

- Exact screen layouts and colour-word abbreviations.
- How the firmware gets the app's colour table (generated header, or a check in
  busPirate's tests that the two match).
- Whether OLED vs LCD is a build flag or a separate patch only.

## Testing

- Native unit tests for the screen transformer (as `test_LcdScreenTransformer`):
  each mode's rows, unused pins absent, LED mode without a clock wire.
- On hardware, one batched session: I2C scan finds 0x3C; boot screen; connection
  screen; app enters I2C / SPI / UART / 1-Wire / LED and the OLED follows; OLED
  unplugged → board still works.
