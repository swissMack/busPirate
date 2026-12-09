# Bit Pirate 2.42" OLED status screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drive a 2.42" SSD1309 128x64 I2C OLED from the ESP32 Bit Pirate in place of the 16x2 LCD, showing start-up, connection, adapter and a per-mode loom wiring overview.

**Architecture:** In the firmware tree, the LCD's bit-banged I2C is extracted into `SoftI2c`. A new `Ssd1309` driver (text-only, 6x8 font, 21x8 cells) and a pure `OledScreenTransformer` feed an `OledView`, which replaces `LcdView` in `S3DevKitBoard`'s `CompositeDeviceView`. The result ships as `firmware/bitpirate-1.8-oled.patch` in busPirate. A busPirate test checks that the firmware's loom colours match the app's `BP6_CABLE`.

**Tech Stack:** C++17, Arduino-ESP32 + FreeRTOS (PlatformIO, Homebrew `pio`), Unity native tests; Python/pytest in busPirate.

**Spec:** `docs/superpowers/specs/2026-12-09-bitpirate-oled-design.md`

**Repos:**
- Firmware: `~/Documents/GitHub/ESP32-Bit-Pirate-lcd`. Branch `oled` off `lcd` HEAD `4fc31c23`.
- App/docs: `~/Documents/GitHub/busPirate`, branch `bitpirate-oled`.

## Global Constraints

- Pins: SDA **GPIO 8**, SCL **GPIO 9** (build flags `OLED_SDA_PIN=8`, `OLED_SCL_PIN=9`, replacing `LCD_SDA_PIN`/`LCD_SCL_PIN` in both `s3-devkit` envs). GPIO 8/9 stay in `PROTECTED_PINS`.
- Address: probe **0x3C**, then **0x3D**. The panel ACKs (D1/D2 bridged).
- Never use `Wire`/`Wire1`. Both hardware I2C controllers belong to the I2C mode.
- Text grid: **21 columns x 8 rows** (6x8 cells, 5x7 glyphs, ASCII 0x20–0x7E; other bytes draw as `?`).
- Loom colours exactly as the app's `BP6_CABLE`: VOUT red, IO0 orange, IO1 yellow, IO2 green, IO3 blue, IO4 purple, IO5 brown, IO6 grey, IO7 white, GND black.
- GPIO→loom label: 13 IO0, 12 IO1, 11 IO2, 10 IO3, 18 IO4, 17 IO5, 16 IO6, 15 IO7; any other GPIO → `G<n>` with no colour.
- No OLED answering → every `OledView` method returns at once; the firmware behaves exactly as without it.
- No new library dependencies.
- Native tests: `pio test -e native-tests` (675 pass before this work, and all must still pass).

## Review Focus

1. **OLED unplugged at boot**: `begin()` returns false fast (no multi-second retry loops), and the board boots and runs modes normally. Pinned in Task 4 by `test_view_absent_is_inert` and the hardware check.
2. **OLED unplugged mid-session**: writes NACK, so the view must not block or spin. `Ssd1309::writeRows` gives up after its retries and returns false. Pinned in Task 2 (`test_write_rows_stops_on_nack`).
3. **A mode with more pins than fit** (more than 5 pins + GND + VIO): it must page, not truncate silently. Pinned in Task 3 (`test_many_pins_page`).
4. **Pins off the loom** (e.g. GPIO 6): shown as `G6` with a blank colour, never a wrong colour. Pinned in Task 3 (`test_off_loom_pin`).
5. **Long IP / adapter names / non-ASCII**: they are cut to 21 columns, and an unknown byte draws `?`. Pinned in Task 3 (`test_truncates_to_21`) and Task 2 (`test_font_unknown_char`).

---

### Task 1: Extract `SoftI2c` from `Lcd1602`

**Files:**
- Create: `src/Boards/Common/Views/SoftI2c.h`, `src/Boards/Common/Views/SoftI2c.cpp`
- Modify: `src/Boards/Common/Views/Lcd1602.h`, `Lcd1602.cpp` (use `SoftI2c`; drop the moved private methods)

**Interfaces:**
- Produces:
  ```cpp
  class SoftI2c {
  public:
      void begin(uint8_t sdaPin, uint8_t sclPin);   // lines released high
      bool busHasPullups();                          // both lines idle high
      void recover();                                // 9 clocks + stop
      bool probe(uint8_t addr7);                     // true = ACK
      // start, addr<<1, bytes..., stop. True only if every byte ACKed.
      bool write(uint8_t addr7, const uint8_t* data, size_t len);
      bool read(uint8_t addr7, uint8_t* data, size_t len);
  };
  ```
  Same timing as today (`HALF_US = 20`, `INPUT_PULLUP` release).

- [ ] **Step 1:** Create branch `oled` off `lcd` in the firmware tree. Run `pio test -e native-tests` and record the pass count (expect 675).
- [ ] **Step 2:** Move `sdaHigh/sdaLow/sclHigh/sclLow/busFree/start/stop/writeByteBus/readByteBus/probe/recoverBus/busHasPullups` from `Lcd1602` into `SoftI2c`, unchanged in behaviour. `Lcd1602` holds a `SoftI2c bus;`. `sendPort` keeps its 3-try retry, calling `bus.write(addr, &value, 1)` and `bus.recover()` on failure. `readPort` uses `bus.read`.
- [ ] **Step 3:** Build with `pio run -e s3-devkit-n16-r8` (expect SUCCESS) and run the native tests (same count, all pass).
- [ ] **Step 4:** Commit `lcd: extract bit-banged I2C into SoftI2c`.

### Task 2: `Ssd1309` driver and font

**Files:**
- Create: `src/Boards/Common/Views/Font5x7.h` (glyph table, `const uint8_t FONT5X7[95][5]`, column-major, LSB = top row, ASCII 0x20–0x7E, public-domain classic glcdfont glyphs)
- Create: `src/Models/OledScreen.h`
- Create: `src/Boards/Common/Views/OledFrame.h/.cpp` (pure, native-testable: text → page bytes)
- Create: `src/Boards/Common/Views/Ssd1309.h/.cpp`
- Test: `test/Views/test_OledFrame.cpp`, `test/Views/test_Ssd1309.cpp` (register both in `test/test_main.cpp`)

**Interfaces:**
- Consumes: `SoftI2c` (Task 1). The test uses an interface seam: `Ssd1309` writes through `II2cBus` (`virtual bool write(uint8_t addr7, const uint8_t*, size_t)`, `virtual bool probe(uint8_t)`), which `SoftI2c` implements. Add the `: public II2cBus` base to `SoftI2c` in this task, with the header at `src/Boards/Common/Views/II2cBus.h`.
- Produces:
  ```cpp
  // src/Models/OledScreen.h (created in this task; Task 3 includes it)
  using OledScreen = std::array<std::string, 8>;
  // 128 bytes for one text row: 21 cells x 6 px, then 2 blank columns.
  std::array<uint8_t, 128> OledFrame::renderRow(const std::string& text);
  class Ssd1309 {
  public:
      explicit Ssd1309(II2cBus& bus);
      bool begin();                            // probe 0x3C then 0x3D, init, clear
      bool present() const;
      uint8_t address() const;
      // Sends only rows that differ from the last successful write.
      bool writeRows(const OledScreen& screen);
  };
  ```
- Protocol values: control byte **0x00** before command bytes and **0x40** before data. Init sequence, in this order: `AE, D5 A0, A8 3F, D3 00, 40, 20 02 (page addressing), A1, C8, DA 12, 81 7F, D9 F1, DB 34, A4, A6, AF`. No `8D` charge-pump command (SSD1309; the board has its own boost). Per row r: commands `B0+r, 00, 10`, then 128 data bytes. Each I2C transaction may be retried up to 3 times with `recover()` in between (as `sendPort` does).

- [ ] **Step 1: Failing tests** in `test_OledFrame.cpp`:
  - `test_render_space_is_blank`: all 128 bytes of `renderRow(" ")` are 0.
  - `test_render_A_matches_font`: bytes 0..4 equal `FONT5X7['A'-0x20]`, byte 5 is 0.
  - `test_render_cuts_at_21`: `renderRow(std::string(30,'A'))`: bytes 120..125 are A's glyph+gap for cell 20; bytes 126,127 are 0.
  - `test_font_unknown_char`: `renderRow("\xC3")` equals `renderRow("?")`.

  In `test_Ssd1309.cpp`, with a `FakeI2cBus` that records every write and can be set to ACK only some addresses or to NACK everything:
  - `test_begin_probes_3c_then_3d`: the fake ACKs only 0x3D, so `begin()` is true and `address()` is `0x3D`.
  - `test_begin_absent`: the fake NACKs everything, so `begin()` is false, `present()` is false, and at most 2 probes plus no init writes are recorded.
  - `test_begin_sends_init_sequence`: the first command bytes after the probe equal the init list above (with control byte 0x00).
  - `test_write_rows_only_changed`: `writeRows(a)` then `writeRows(b)`, where b differs from a in row 3 only. The second call writes exactly one data transfer, preceded by commands `B3 00 10`.
  - `test_write_rows_stops_on_nack`: once the fake starts NACKing, `writeRows` returns false after at most 3 attempts for the first row and records no further rows.
- [ ] **Step 2:** Run `pio test -e native-tests`. Expect a compile failure or FAIL on the new tests.
- [ ] **Step 3:** Implement `Font5x7.h`, `OledFrame::renderRow`, `II2cBus`, and `Ssd1309` per the interfaces. `begin()` ends by writing a blank screen and filling the last-row cache.
- [ ] **Step 4:** Run the native tests. Expect all to pass.
- [ ] **Step 5:** Commit `oled: SSD1309 text driver over SoftI2c`.

### Task 3: `OledScreenTransformer` — screen text

**Files:**
- Create: `src/Transformers/OledScreenTransformer.h/.cpp` (pure, no Arduino headers)
- Test: `test/Transformers/test_OledScreenTransformer.cpp` (register in `test_main.cpp`, including the `.cpp` like `LcdScreenTransformer`)

**Interfaces:**
- Produces:
  ```cpp
  class OledScreenTransformer {
  public:
      static OledScreen splash(const std::string& version);
      static OledScreen connection(TerminalTypeEnum type, const std::string& ip);
      static OledScreen adapter(const std::string& name);
      // Empty = the mode has no pins; the caller shows connection().
      static std::vector<OledScreen> pinPages(const PinoutConfig& config);
      static std::string loomColour(const std::string& loomLabel);  // "" if none
  };
  ```
  Every row is exactly 21 chars (cut, then space-padded). Pin parsing (`" GPIO "` marker, leading digits, last word of the name) and `loomLabel` are the same as in `LcdScreenTransformer`: move them into a shared `src/Transformers/LoomPins.h/.cpp` (`struct LoomPin {std::string name, number;}; std::vector<LoomPin> parseLoomPins(const PinoutConfig&); std::string loomLabel(const std::string& gpio);`) and have both transformers use it.
- Layouts (row 0 = top). Unlisted rows are blank:
  - splash: `Bit Pirate` / version.
  - connection: row 0 `Bit Pirate`, row 2 `USB` or `WiFi`, row 3 the IP (WiFi only). The WiFi rules are the same as the LCD's (WiFiAp/WiFiClient with a non-empty IP other than `0.0.0.0`).
  - adapter: row 0 name.
  - pin rows: `fit(label,4) + fit(colour,7) + fit(signal,10)`, e.g. `"IO0 orange SDA       "`.
  - pin page: row 0 the mode name; then up to **5** pin rows; then `GND black` and `VIO red`. More than 5 pins → several pages, each with row 0 = `<MODE> n/m` and 6 pin rows; GND/VIO go on the last page only, if they fit, otherwise on an extra page.
  - LED: row 0 `LED`; then the DATA pin row; `GND black`; `5V  DevKit 5V pin`. No clock row.

- [ ] **Step 1: Failing tests**, with exact strings:
  - `test_i2c_page`: mode `I2C`, mappings `{"SDA GPIO 13","SCL GPIO 12","FREQ 100000"}` → one page with rows `I2C`, `IO0 orange SDA`, `IO1 yellow SCL`, `GND black`, `VIO red` (each padded to 21) and rows 5–7 blank.
  - `test_spi_page`: MISO 18, CS 17, CLK 16, MOSI 15 → rows `IO4 purple MISO`, `IO5 brown  CS`, `IO6 grey   CLK`, `IO7 white  MOSI`.
  - `test_led_page`: LED with DATA and CLK pins → no row contains `CLK`, and the last two rows are `GND black` and `5V  DevKit 5V pin`.
  - `test_off_loom_pin`: `DATA GPIO 6` → row `G6         DATA`.
  - `test_many_pins_page`: 8 pins → 2 pages; page 1 row 0 starts `<MODE> 1/2`; together the pages hold 8 pin rows and exactly one `GND black`.
  - `test_no_pins_empty`: a mode with no GPIO mappings → empty vector.
  - `test_connection_wifi` / `test_connection_usb` / `test_connection_zero_ip`: mirror the LCD tests with the new rows.
  - `test_truncates_to_21`: an adapter name of 30 chars → row 0 is its first 21 chars.
  - `test_colours_match_table`: `loomColour` for `VOUT, IO0..IO7, GND` equals the Global Constraints list; `loomColour("G6") == ""`.
  - Existing `test_LcdScreenTransformer` tests still pass after the `LoomPins` move.
- [ ] **Step 2:** Run the native tests. Expect FAIL.
- [ ] **Step 3:** Implement `LoomPins` and `OledScreenTransformer`, and switch `LcdScreenTransformer` to `LoomPins`.
- [ ] **Step 4:** Run the native tests. Expect all to pass.
- [ ] **Step 5:** Commit `oled: screen layouts with loom colours`.

### Task 4: `OledView` on the S3 DevKit

**Files:**
- Create: `src/Boards/Common/Views/OledView.h/.cpp`
- Modify: `src/Boards/S3DevKit/S3DevKitBoard.h` (`OledView oledView{OLED_SDA_PIN, OLED_SCL_PIN}; CompositeDeviceView deviceView{ledView, oledView};`)
- Modify: `platformio.ini` — both `s3-devkit` envs: replace the LCD block with `; --- 2.42" SSD1309 OLED status screen (bit-banged I2C) ---`, `-DOLED_SDA_PIN=8`, `-DOLED_SCL_PIN=9`
- Test: `test/Views/test_OledView.cpp` if `test/freertos` fakes cover semaphores/timers (check the existing test fakes first). Otherwise this task's proof is the build plus Task 6's hardware check.

**Interfaces:**
- Consumes: `SoftI2c`, `Ssd1309` (Task 2), `OledScreenTransformer` (Task 3).
- Produces: `class OledView : public NoScreenDeviceView` with the same public methods and the same behaviour as `LcdView`: splash once for `SPLASH_MS = 2000`, `welcome` → connection, `show` → pin pages (paging timer `PAGE_MS = 3000` only when there is more than one page; no pins → connection), `adapterMode` → adapter, `clear()` is a no-op, one mutex around all driver and page state.

- [ ] **Step 1:** If testable: `test_view_absent_is_inert`. With no device answering, `initialize()`, `show()` and `welcome()` return without writing anything beyond the probes. Run it and watch it fail.
- [ ] **Step 2:** Implement `OledView` by mirroring `LcdView`, with `Ssd1309::writeRows` in place of `Lcd1602::write`. Drop the `LCD_SELFTEST` block.
- [ ] **Step 3:** Run `pio run -e s3-devkit-n16-r8` (expect SUCCESS) and the native tests (all pass).
- [ ] **Step 4:** Commit `oled: OledView replaces LcdView on the S3 DevKit`.

### Task 5: Patch, colour check and docs in busPirate

**Files:**
- Create: `firmware/bitpirate-1.8-oled.patch` = `git -C <fw> diff 4fc31c23 oled` (applies after `bridge-raw`, i.e. last)
- Create: `tests/test_bitpirate_oled_patch.py`
- Modify: `docs/bitpirate.md` (new OLED section after the bridge-raw section), and `docs/bitpirate-wiki` if it has an LCD page

**Interfaces:**
- Consumes: the `loomColour` table lines in the patch (`+` lines with `{"IO0", "orange"}` pairs), and `buspirate.boards.bp6.BP6_CABLE`.

- [ ] **Step 1: Failing test** `test_oled_patch_colours_match_bp6_cable`: read the patch, regex-extract `{"<label>", "<colour>"}` pairs, and assert the dict equals `BP6_CABLE`. Also `test_oled_patch_uses_gpio_8_9`: the patch contains `-DOLED_SDA_PIN=8` and `-DOLED_SCL_PIN=9`.
- [ ] **Step 2:** Run `uv run pytest tests/test_bitpirate_oled_patch.py -v`. Expect FAIL (no patch yet).
- [ ] **Step 3:** Export the patch. Check that the whole stack applies cleanly to a fresh v1.8 checkout in order (mode-led, dock-pins, webui-start, lcd, bridge-raw, oled) with `git apply --check` for each, then `git apply`. Run `pio run -e s3-devkit-n16-r8` there. Expect SUCCESS.
- [ ] **Step 4:** Run the test again. Expect PASS. Run the full `uv run pytest`. Expect no new failures.
- [ ] **Step 5:** Docs: wiring table (GND→G, VDD→**3V3**, SCL→GPIO 9, SDA→GPIO 8, either 4-pin header), address 0x3C/0x3D jumper, the D2 "ACK" bridge note, install order, and how to go back to the LCD (don't apply the OLED patch).
- [ ] **Step 6:** Commit `firmware: OLED status screen patch, colour check, docs`.

### Task 6: Hardware check (one batched session, owner present)

Per the owner's rules: show this list first, ask how things are wired before giving steps, keep steps short, and do everything in one session with the hardware attached.

- [ ] **Step 1:** Flash app-only over the UART port: `uvx --from esptool esptool --port <port> write-flash 0x10000 .pio/build/s3-devkit-n16-r8/firmware.bin`.
- [ ] **Step 2:** OLED **unplugged**: the board boots, the app connects, and an I2C scan works. This proves Review Focus 1.
- [ ] **Step 3:** Owner confirms each wire end-to-end (pin name + colour): GND→G, VDD→3V3, SCL→GPIO 9, SDA→GPIO 8. Reset: the splash shows, then the connection screen (USB, or WiFi + IP).
- [ ] **Step 4:** From the app enter I2C, SPI, UART, 1-Wire and LED. For each, photograph or read the screen and compare it with the app's wiring view. Colours and IO numbers must match.
- [ ] **Step 5:** Unplug the OLED while in a mode and change mode. The board still responds, and a mode change feels as quick as without the OLED. Plug it back in: the screen returns within about a second, without a reboot.
- [ ] **Step 6:** If the image is mirrored or upside down, swap `A1/C8` ↔ `A0/C0` in the init sequence, then rebuild, re-export the patch and re-run the Task 5 tests. Record the results in the busPirate memory/docs.
