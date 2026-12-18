# Bit Pirate touch screen: every mode, DIO pins, one-cable docs

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** the touch screen offers a wiring guide for every Bit Pirate mode that uses pins, shows the
pins DIO is actually using, and the docs describe the one-cable, four-wire hookup proven on 2026-12-18.

**Architecture:** the app stays the single source of wiring: new loom guides live in
`buspirate/boards/bitpirate_loom_guides.py` and `scripts/gen_display_tables.py` turns them into
`display/src/generated/WiringTables.h`, as it does for the five guides today. The firmware does not
fix most pins (it asks at mode entry, defaulting to the last value), so a guide is a recommended
loom wiring plus the GPIO number to type. DIO: the firmware remembers each pin's role and re-sends
the mode line after every DIO command.

**Branches:** busPirate `bitpirate-touch`, firmware `touch`. Nothing pushed.

## Global constraints
- Loom: IO0..IO7 = GPIO 13, 12, 11, 10, 18, 17, 16, 15 (`DOCK_GPIOS`); GND first in every guide.
- Link line at most 200 bytes; mappings are `<SIGNAL> GPIO <n>` (optional trailing ` ...`).
- Screen fonts: no em dash or arrows (use `-`, `LV_SYMBOL_RIGHT`).
- Simple, one-tap UI. Commit files by name (iCloud makes "X 2" copies).

## Loom wiring for the new guides (reuses the I2C / SPI / UART positions)

| Mode (firmware name) | Title | Rows (io: signal) | Supply |
|---|---|---|---|
| HDUART | Half-duplex UART | IO4: RX/TX | none |
| 2WIRE | 2-wire | IO0: DATA, IO1: CLK, IO2: RST | VOUT |
| 3WIRE | 3-wire (93Cxx) | IO5: CS, IO6: SK, IO7: DI, IO4: DO | VOUT |
| INFRARED | Infrared | IO0: IR TX, IO1: IR RX | VOUT |
| JTAG | JTAG scan | IO0..IO7: SCAN | none (target powered) |
| I2S | I2S | IO0: BCLK, IO1: LRCLK, IO2: DATA | VOUT |
| CAN | CAN (MCP2515) | IO5: CS, IO6: SCK, IO7: SI, IO4: SO | VOUT, note on 5V boards |
| ETHERNET | Ethernet (W5500) | IO5: CS, IO6: SCK, IO7: SI, IO4: SO | VOUT 3V3 |
| SUBGHZ | Sub-GHz (CC1101) | IO6: SCK, IO4: MISO, IO7: MOSI, IO5: CS, IO0: GDO0 | VOUT 3V3 |
| RFID | RFID (PN532) | IO0: SDA, IO1: SCL | VOUT |
| RF24 | nRF24 | IO0: CE, IO5: CSN, IO6: SCK, IO7: MOSI, IO4: MISO | VOUT 3V3 |
| FM | FM (Si4713) | IO0: SDA, IO1: SCL, IO2: RST | VOUT 3V3 |
| CELL | Cellular modem | IO4: TX, IO5: RX | modem's own |
| LORA | LoRa (SX1262) | IO6: SCK, IO4: MISO, IO7: MOSI, IO5: CS, IO2: RST, IO1: BUSY, IO0: DIO1 | VOUT 3V3 |
| DIO | DIO | info only: "any IO wire; type its GPIO" | - |

No button: USB, BLUETOOTH, WIFI, EXPANDER (no wiring). Firmware mode strings come from
`ModeEnumMapper::toString` (checked in Task 1 against the firmware source).

## Tasks

### Task 1: app loom guides + generator (busPirate)
- [ ] Test `tests/test_bitpirate_loom_guides.py`: every guide's io is a loom label, GND, VOUT or 5V;
  GND first; every IO's GPIO is in `DOCK_GPIOS`; each mode string is one the firmware maps
  (list copied from `ModeEnumMapper`); no two signals share a wire within a guide (JTAG excepted:
  one SCAN per wire); every firmware mode with a pinout (PinoutTransformer) has a guide or is DIO.
- [ ] Add `bitpirate_loom_guides.py` (table above, each row with a short note naming the GPIO to type).
- [ ] Generator emits all guides; test the generated header is up to date (existing pattern).
- [ ] `make test` green; commit.

### Task 2: screen pick list for 20 buttons (display)
- [ ] Native test: `ScreenState` guide lookup works for every new mode; DIO guide is info-only.
- [ ] `drawPick`: scrollable grid (2 columns portrait, 3 landscape), Board button pinned first,
  fixed top bar; guide steps show "type GPIO n when asked" when the note says so.
- [ ] Flash, owner checks scrolling and two guides (CAN, JTAG) on the bench.

### Task 3: DIO pins on the board page (firmware + display)
- [ ] Firmware native test `test/Transformers/test_DioPinsTransformer.cpp`: roles map -> lines
  `PWM GPIO 13`, `OUT GPIO 12`, `IN GPIO 11`, `PULLUP GPIO 10`; at most 8, 9th adds ` ...`.
- [ ] `DioController` records a role per pin in each handler (set/pwm/servo/toggle/pulse/pullup/
  pulldown/jam; reset removes); cleared on leaving DIO and on the screen's HiZ.
- [ ] `ActionDispatcher::dispatch`: in DIO, after a command, if the lines changed, `show()` again.
- [ ] Display test: a `MODE|DIO|PWM GPIO 13` line lights IO0 with "PWM"; the screen stays on the
  board page (same mode, new pins). Regenerate `firmware/bitpirate-1.8-touch.patch`; patch tests.
- [ ] Flash DevKit; bench: `m dio`, `pwm 13`, `set 12 HI` -> board page shows IO0 PWM, IO1 OUT.

### Task 4: one-cable docs
- [ ] `docs/bitpirate.md` touch section, `docs/bitpirate-touch-display-board.md` (power + board
  dimensions from Waveshare: 37.1 x 58.8 mm glass, PCB 35 x 48.2, holes 29 x 42.2 at 3 mm in,
  9.7 mm deep with headers), `docs/bitpirate-touch-link-wiring.svg`: four wires, 5V from the
  DevKit to the screen's left-header 5V pin, screen USB-C empty (never both).
- [ ] Record the 2026-12-18 bench results in the board notes' checklist.

### Final
- [ ] Whole-branch review (fresh reviewer), fixes, owner sign-off before any push or PR.
