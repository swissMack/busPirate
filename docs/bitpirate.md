# ESP32 Bit Pirate

The [ESP32 Bit Pirate](https://github.com/geo-tp/ESP32-Bit-Pirate) is
firmware that turns an ESP32-S3 board into a Bus Pirate-style tool. The
dashboard drives one on an **ESP32-S3-DevKitC-1** alongside the Bus Pirate v3
and v4: I2C, SPI and UART from the same panels, plus the board's own command
line in the Terminal panel.

It is a different kind of device, and the dashboard shows only what it can
really do.

## Connecting

1. Flash it with the [web flasher](https://geo-tp.github.io/ESP32-Bit-Pirate/webflasher/),
   choosing the **s3-devkit** build (**s3-devkit-n16-r8** for a board with
   16 MB flash and 8 MB PSRAM).
2. Plug in the DevKit's port marked **USB** (on some boards **USB OTG**), not
   the one marked **UART** (or **USB TTL**). The firmware talks over the
   ESP32-S3's own USB, and the UART port only carries boot messages. Flashing
   works on either port.
3. Connect as usual. The port shows as *Espressif ESP32 USB (ESP32 Bit
   Pirate)*.

A freshly plugged-in board spends about three seconds choosing its terminal
before it listens. If connecting fails straight after plugging in, wait a
moment and connect again.

To try it without hardware, pick **simulated-bitpirate** from the port list,
or run `buspirate dashboard --demo --variant bitpirate`.

## The board LED (mode colours)

With the [mode-LED firmware](#installing-the-mode-led-firmware), the DevKit's
RGB LED shows which mode the board is in:

| LED | Mode | What it means |
|-----|------|---------------|
| off | HiZ | Every pin released; safe to rewire |
| blue | I2C | The I2C pins are driven (loom IO0 / IO1) |
| green | SPI | The SPI pins are driven (loom IO4–IO7) |
| yellow | UART or HDUART | The UART pins are in use (loom IO4 / IO5) |
| cyan | 1-Wire | The 1-Wire pin is in use |
| dim white | any other mode | Pins in use; see the mode's own help |

The Bit Pirate has no switchable power supply, so there is no V-reg colour:
its 3V3 pin is live whenever the board has USB power. Stock firmware leaves
the LED dark after a short Wi-Fi flash at boot (white while trying, then green
when connected, blue when no network is saved, red when it fails).

### Installing the mode-LED firmware

The LED colours come from a small patch to geo-tp's v1.8 firmware, kept in
this repo as `firmware/bitpirate-1.8-mode-led.patch` and offered upstream as
[PR #191](https://github.com/geo-tp/ESP32-Bit-Pirate/pull/191). It makes the
LED the DevKit's display (`RgbLedView`): each mode change lights it, and the
**Screen brightness** setting in the board's `system` menu sets how bright it
is (default 9 %). It changes nothing the dashboard relies on; the board still
reports version `1.8`. It also adds pin 48 (the LED) to the protected pins,
and puts the colour key in the board's own `help`. When the board starts in
Web CLI mode, its Wi-Fi status colours (white, blue, green, red) go through
the same driver, so the mode colours keep working there too.

Build it with [PlatformIO](https://platformio.org), then merge the parts
into one image:

```sh
git clone --branch v1.8 https://github.com/geo-tp/ESP32-Bit-Pirate.git
cd ESP32-Bit-Pirate
git apply /path/to/busPirate/firmware/bitpirate-1.8-mode-led.patch
pio run -e s3-devkit-n16-r8          # or s3-devkit for an 8 MB board
B=.pio/build/s3-devkit-n16-r8
python3 -m esptool --chip esp32s3 merge_bin -o $B/firmware.factory.bin \
  --flash_mode dio --flash_freq 80m --flash_size 16MB \
  0x0 $B/bootloader.bin 0x8000 $B/partitions.bin \
  0xe000 ~/.platformio/packages/framework-arduinoespressif32/tools/partitions/boot_app0.bin \
  0x10000 $B/firmware.bin
```

Flash it without moving the cable: in the board's terminal, type `system`,
pick **Bootloader** and answer `y`. The board restarts into Espressif's
flashing mode, and a new `/dev/cu.usbmodem…` port appears:

```sh
python3 -m esptool --chip esp32s3 --port /dev/cu.usbmodemXXXX \
  --before no_reset --after hard_reset write_flash 0x0 $B/firmware.factory.bin
```

On the USB TTL (CH340) port, use the default reset and `--baud 460800`:
921600 fails there.

**Dock pins as the firmware's own default.** Stock v1.8 starts I2C on
GPIO 6 / 7, which the Bit Pirate Dock does not bring out, and SPI with CS
and MISO the other way round from the Dock. This app answers the Dock's pins
each time it enters a mode, but the firmware keeps them only until a reset,
so the Web CLI (which starts after one) was back on its own.
`firmware/bitpirate-1.8-dock-pins.patch` moves the DevKit builds' defaults
to the Dock's, so both terminals agree from power-up:

| Mode | Pins (Bus Pirate 6 loom label, GPIO) |
|------|------|
| I2C | SDA IO0 (GPIO13), SCL IO1 (GPIO12) |
| SPI | MISO IO4 (GPIO18), CS IO5 (GPIO17), CLK IO6 (GPIO16), MOSI IO7 (GPIO15) |
| 1-Wire | data IO0 (GPIO13) |

UART already defaults to TX IO4 (GPIO18) and RX IO5 (GPIO17).

Apply it after the mode-LED patch, before `pio run`:

```sh
git apply /path/to/busPirate/firmware/bitpirate-1.8-dock-pins.patch
```

`firmware/bitpirate-1.8-webui-start.patch` adds the Wi-Fi command
`webui start`, which the app's **Switch to Web CLI** button uses: it saves a
one-shot flag and restarts, and the next boot goes straight to WiFi Connect
without the button. It suits every board, Dock or not; apply it the same way
(`git apply`, as in the install block below).

To keep the Wi-Fi network the board has saved, flash only the app
(`$B/firmware.bin` at `0x10000`) rather than the merged image: the merged
image also blanks the settings area at `0x9000`.

To go back to stock, flash the release `.bin` from
[geo-tp's releases](https://github.com/geo-tp/ESP32-Bit-Pirate/releases/tag/v1.8)
at `0x0` the same way.

### Status LCD (optional, local patch)

A 16x2 HD44780 LCD with an FC-113 (PCF8574) I2C backpack can show how to
reach the board and which wire goes where. It is a local patch, not offered
upstream: `firmware/bitpirate-1.8-lcd.patch`. Without an LCD fitted the
firmware behaves as before, and the RGB LED keeps working the same.

**What it shows**

- At start-up, `Bit Pirate 1.8` for about 2 s.
- In HiZ, or any mode without pins, the connection screen: `Bit Pirate WiFi`
  with the full IP on line 2, or `Bit Pirate USB` with line 2 blank.
- In a mode with pins, a wiring guide for that mode: only the pins in use,
  named by signal and by Bus Pirate 6 loom label (`SDA IO0`, `SCL IO1`), so
  it matches the heat shrink on the loom. A GPIO that is not on the Dock's
  header shows as `G` and its number (`G6`). It follows the pins actually
  configured. Modes with more pins than fit
  alternate pages every 3 s. Frequency and baud are not shown.
- In LED mode, the three wires of a WS2812 / NeoPixel strip, the only kind
  this build drives: `LED   DATA IO7` and `GND   5V`. The clock pin (IO6) is
  left off; a 3-wire strip has no clock wire, so IO6 stays unconnected.

**Wiring.** All four wires go to the DevKit's left header row:

| Backpack | DevKit pin |
|---|---|
| VCC | 5V |
| GND | G |
| SDA | GPIO 8 |
| SCL | GPIO 9 |

GPIO 8 and 9 are unused in the s3-devkit build and are added to the
protected pins, so no mode can be configured onto them. They sit on the
DevKit's own header, not behind the Dock's level shifters, so the VIO switch
does not matter. Leave the Dock's POWER header alone.

**Resistors.** The FC-113 pulls SDA and SCL up to its 5 V. Remove those two
pull-ups from the backpack (the two `472` below the PCF8574, see
`docs/BitPirate LCD/backpack-pullups-annotated.jpg`) so the ESP32 never sees
5 V; check SDA→VCC and SCL→VCC read open afterwards. No resistors need to be
fitted: the firmware uses the ESP32's own pull-ups (about 45 kΩ) and runs the
LCD's I2C at about 25 kHz, which they can drive. External 4.7 kΩ to 3V3 still
work if you prefer them. Verified on the owner's blue 1602 + FC-113,
2026-11-27, LCD powered from the DevKit's 5V pin.

Wire SDA and SCL to the **DevKit's** GPIO 8 and 9, not to the Bus Pirate
loom: the loom's IO labels are different pins (loom IO7 is GPIO15).

**Level fallback.** The PCF8574 at 5 V wants a high of at least 3.5 V and the
ESP32 only gives 3.3 V, so wire it directly first. If the screen shows
garbage, misses updates or does not answer, put one 1N4148 or 1N400x diode in
series in the backpack's 5 V lead and re-check the contrast. The firmware
looks for the LCD at address 0x27 (PCF8574T) and then 0x3F. Turn the
contrast pot on the backpack after first power-up.

**Installing.** Apply it last, after the other three patches, in this order:
mode-LED, dock-pins, webui-start, then LCD. No other order is supported.

```sh
git apply /path/to/busPirate/firmware/bitpirate-1.8-mode-led.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-dock-pins.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-webui-start.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-lcd.patch
pio run -e s3-devkit-n16-r8
```

Flash only the app over the UART port (the CP2102), so the saved Wi-Fi stays:

```sh
B=.pio/build/s3-devkit-n16-r8
python3 -m esptool --chip esp32s3 --port /dev/cu.usbserial-0001 \
  --baud 460800 write_flash 0x10000 $B/firmware.bin
```

**Bring-up check.** To decide between direct wiring and the diode, build a
self-test firmware:

```sh
PLATFORMIO_BUILD_FLAGS="-DLCD_SELFTEST=10000" pio run -e s3-devkit-n16-r8
```

The 10000-round test runs for some seconds at boot before the result appears,
so the board can look hung until then. The result screen then stays for 5 s:
it shows `LCD selftest` and `errors <E>` on the LCD, and
prints the same on the UART0 log. With 0 errors, keep the direct wiring;
otherwise fit the diode. Flash the normal build afterwards.

Hardware verification of this patch is still pending: it builds and its
native tests pass, but it has not yet been run on the board.

### Binary-safe UART bridge (optional, local patch)

The stock UART `bridge` drops every 0x00 byte in both directions: on the way
in, 0x00 is read as "no key", and on the way out the byte goes through a text
string. That is harmless for typing, but it breaks binary protocols such as
esptool. `firmware/bitpirate-1.8-bridge-raw.patch` adds `bridge raw` next to
it. The plain `bridge` stays exactly as before.

- `bridge raw` passes every byte, 0x00 included, between the USB terminal and
  the UART pins (by default TX loom IO4 = GPIO18, RX loom IO5 = GPIO17; VIO
  switch on 3V3).
- It works on the USB serial terminal only, and refuses over Wi-Fi.
- It runs at the UART mode's configured baud. A button on the board stops it,
  like the plain bridge.

Apply it after the LCD patch: `git apply …/bitpirate-1.8-bridge-raw.patch`.

To flash another ESP32 through it, enter UART mode at 115200 8N1, run
`bridge raw`, put the target into download mode by hand (IO0 low, pulse EN),
then point esptool at the Bit Pirate's USB port:

```sh
python3 -m esptool --chip esp32s3 --port /dev/cu.usbmodem… --baud 115200 \
  --before no_reset --after no_reset flash_id
```

Leave `--baud` at the bridge's baud. esptool cannot change it through the
bridge.

### Status OLED (optional, local patch, replaces the LCD)

A 2.42" 128x64 OLED (SSD1309, sold as "2.42OLED-IIC") can stand in for the
16x2 LCD. It is a glanceable status screen: nothing to press, it just follows
the board. Patch: `firmware/bitpirate-1.8-oled.patch`. It replaces the LCD in
the firmware, so fit one or the other. To go back to the LCD, build without
this patch. Without an OLED fitted, the firmware behaves as before. The
screen is drawn in the background, so mode changes are not slowed down by
it. Every 5 s it re-starts and redraws the display, so an OLED plugged in
after start-up, or unplugged and plugged back in, lights up within 5 s
without a reset.

**What it shows** (8 lines of 21 characters)

- At start-up, `Bit Pirate` and the version for about 2 s.
- In HiZ, or any mode without pins, `Bit Pirate`, then `USB` or `WiFi` and
  the IP.
- In a mode with pins, one line per wire in use: loom label, wire colour,
  signal, then the ground and supply wires. For I2C:

  ```
  I2C
  IO0 orange SDA
  IO1 yellow SCL
  GND black
  VIO red
  ```

  The colours are the Bus Pirate 6 loom's, the same as the app's wiring view
  (a busPirate test fails if they ever differ). A GPIO not on the Dock's
  header shows as `G6` with no colour. Modes with more than five pins
  alternate pages every 3 s, with `1/2` and `2/2` after the mode name.
- In LED mode, the 3-wire strip: `IO7 white DATA`, `GND black`, and
  `5V  DevKit 5V pin`. No clock wire.

The screen only *describes* the loom wiring for your target. The OLED itself
never uses a loom wire.

**Wiring.** Use either of the board's two 4-pin headers. They carry the same
GND / VDD / SCL / SDA (neither is a UART). All four wires go to the
DevKit's own header:

| OLED | DevKit pin |
|---|---|
| GND | G |
| VDD | **3V3** (not 5V, not VIO) |
| SCL | GPIO 9 |
| SDA | GPIO 8 |

**Check GND and VDD by the printed labels before powering up.** Reversed,
the 3V3 rail shorts through the OLED (the DevKit's power LED goes out) and
kills the module's input regulator U6. That happened on 2026-12-09: unplug at
once. With U6 lifted the short was gone, so the module can be repaired.

Powered from 3V3, any pull-ups on the OLED board pull to 3.3 V, so nothing
needs removing. The firmware also uses the ESP32's own pull-ups and runs the
I2C at about 25 kHz.

**Board jumpers.** The address pad marked `0X78` (I2C address 0x3C) is
fitted from the factory, and the firmware also tries `0X7A` (0x3D). The note
on the back, "如需ACK应答，请短接D2", means "for an ACK reply, short D2".
D1 and D2 must be bridged (on the owner's board they already carry 0 Ω
links). Without that the display never answers, and the firmware treats it
as absent.

**Installing.** Apply it last, after the bridge-raw patch:

```sh
git apply /path/to/busPirate/firmware/bitpirate-1.8-mode-led.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-dock-pins.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-webui-start.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-lcd.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-bridge-raw.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-oled.patch
pio run -e s3-devkit-n16-r8
```

Flash the app only, as for the LCD. If the picture is upside down, swap
`0xA1`/`0xC8` for `0xA0`/`0xC0` in `Ssd1309.cpp`'s init list.

Verified on hardware 2026-12-09 (DevKit in the Dock, second module): boot
with and without the OLED, I2C / SPI / UART screens match the app's wiring
view, text the right way up, mode changes stay quick with the OLED
unplugged, and the display recovers after a replug and after being plugged
in late. 1-Wire and LED screens are covered by the native tests only.

### Touch screen (second version, local patch)

The second Bit Pirate version uses a **Waveshare ESP32-S3-Touch-LCD-2**
(2" 240x320 touch screen with its own ESP32-S3) instead of the OLED. It
shows the wiring in the Bus Pirate 6 loom colours, walks you through each
guide wire by wire (I2C, SPI, UART, 1-Wire, LED strip), shows the board's
live pins, and has a red **HiZ** button that releases every pin. It turns
with the board (all four ways). The screen runs its own firmware from this
repo's `display/`; the Bit Pirate only sends it short text lines.

Both versions run on the same DevKit and Dock: flash one firmware or the
other. The touch build uses the OLED's GPIO 8/9, so fit one screen only.

**What the screen does not do.** It never changes the Bit Pirate's mode:
pick the mode in the app or the terminal as before, and the screen follows.
A mode without a wiring guide (JTAG, CAN…) shows on the green **Board**
button only. While the link is down the button reads "(last seen)".

**HiZ from the screen.** Tapping HiZ releases the pins at once when the
board is idle, or as soon as the running command ends. The app notices on
its next action, which stops with "Bit Pirate set to HiZ from its screen.
Run the action again."; the action after that works as usual.

**Wiring.** One USB cable, into the DevKit's port printed **USB**, powers
both boards; four wires join them. The screen pins are named by their
**printed label**:

| Screen (printed) | | DevKit pin |
|---|---|---|
| left header, bottom pin (`5V`) | ← | 5V |
| `G` (right header) | ↔ | GND (G) |
| `RX` | ← | GPIO 8 |
| `TX` | → | GPIO 9 |

**The screen's USB-C stays empty while the 5V wire is fitted:** that pin is
the screen's USB 5V line, so a cable there would tie two supplies together.
To reflash the screen, take the 5V wire off first. Leave the screen's `3V3`
and `VBAT` pins free. Picture:
[bitpirate-touch-link-wiring.svg](bitpirate-touch-link-wiring.svg); the
screen's pins and checklist: [bitpirate-touch-display-board.md](bitpirate-touch-display-board.md).

**Installing the Bit Pirate side.** Apply it after the OLED patch, and
build the touch env:

```sh
git apply /path/to/busPirate/firmware/bitpirate-1.8-mode-led.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-dock-pins.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-webui-start.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-lcd.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-bridge-raw.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-oled.patch
git apply /path/to/busPirate/firmware/bitpirate-1.8-touch.patch
pio run -e s3-devkit-touch
```

Flash the app only, as for the LCD. `pio run -e s3-devkit-n16-r8` still
builds the OLED version from the same tree.

**Installing the screen side.** From this repo, with the screen on USB-C:

```sh
cd display && pio run -e waveshare-lcd2 -t upload
```

Back up the factory firmware first if you want it back (16 MB read with
`esptool read_flash`). Without a Bit Pirate, `scripts/display_sim.py` plays
one from the Mac over the screen's USB port.

**Guides for every mode.** The start page scrolls through a wiring guide
for each mode that uses pins: the app's own I2C, SPI, UART, 1-Wire and LED
wiring, and loom wiring for the rest (half-duplex UART, 2-wire, 3-wire,
infrared, JTAG, I2S, CAN, Ethernet, Sub-GHz, RFID, nRF24, FM, cellular,
LoRa, DIO) from `buspirate/boards/bitpirate_loom_guides.py`. The firmware
asks for those pins when the mode starts, so each step names the GPIO to
type. In DIO the board page lights each pin a command touched ("PWM",
"OUT", "PULLUP"...).

**Which way up.** The screen starts in portrait. Its motion sensor turns
it, all four ways, only when it is held clearly tilted for a second; flat
on the bench or leaning back at an angle, it stays as it is.

**Verified so far.** The screen alone with the Mac simulator, 2026-12-17:
every guide, the board page for each mode, HiZ, link loss and garbage on
the line, rotation. With the DevKit, one cable, 2026-12-18: the screen
follows the board's mode; HiZ from the screen while idle, during a run of
I2C scans, and in DIO (a PWM on GPIO 13 stopped and the pin released) each
stopped the app's next action once; no boot noise on the link.

### Two set-ups, one firmware

A Bit Pirate is deployed either with the OLED or with the touch screen. Both
get the same fixes and features, so both are built from **one firmware
branch**, `bitpirate` on the owner's fork of geo-tp's ESP32-Bit-Pirate. It is
v1.8 plus this repo's patches applied in order: mode-led, dock-pins,
webui-start, lcd, bridge-raw, oled, touch. The older branches `lcd` and `oled`
are kept as history only; don't build from them.

| Set-up | Build (`pio run -e …`) | Pins 8 and 9 | Plus |
|---|---|---|---|
| OLED, 8 MB DevKit | `s3-devkit` | OLED SDA, SCL | — |
| OLED, 16 MB DevKit (N16R8) | `s3-devkit-n16-r8` | OLED SDA, SCL | — |
| Touch | `s3-devkit-touch` | link TX, RX to the screen | the screen's own firmware, `display/` env `waveshare-lcd2` |

A DevKit runs one build: pins 8 and 9 are the OLED's or the screen link's,
never both. To find a DevKit's size, `esptool.py --port … flash_id` prints
the flash size.

**Before a change goes to either set-up**, build everything with

```bash
make firmware          # firmware tests, the three builds, the screen's tests and build
```

It refuses to run unless the firmware checkout (`FW_DIR`, default
`~/Documents/GitHub/ESP32-Bit-Pirate-lcd`) is on `bitpirate`, so a fix made
for one set-up can't quietly miss the other. Then flash each set-up from the
same commit, checking the chip with `esptool.py --port … read_mac` first.

## How it differs from a Bus Pirate

| | Bus Pirate v3 / v4 | ESP32 Bit Pirate |
|---|---|---|
| How the dashboard talks to it | binary bitbang protocol | its text command line |
| Target power | switchable 3.3V and 5V supplies | the dock's VIO pin: 5V, 3V3 or 1V8 from its slide switch |
| Voltage | 3.3V and 5V targets | 5V, 3V3 or 1V8 through the dock's level shifters (a bare DevKit is **3.3V only** and not 5V tolerant) |
| Pull-ups | on-board, fed from VPU | the ESP32's internal ones (about 45 kΩ) |
| Pins | fixed probe cable | the dock's Bus Pirate 6 header; the firmware can use any GPIO |
| I2C writes | an ACK reported for every byte | the address is checked with `ping`; later bytes are not reported |
| SPI clock | 30 kHz to 8 MHz | whole MHz: 1, 2, 4 or 8 from the list |
| SPI modes | 0 to 3 | mode 0 only |
| SPI flash | read, dump, write, erase, verify | read, dump and verify |
| UART | send, listen, monitor, bridge | send and monitor |
| Sniffers, 1-Wire | yes | its own: see [In the menu](#in-the-menu) |
| Raw wire, Pins & power | yes | not in the dashboard; DIO drives single pins |

Hidden actions are not errors to work around. They are things this board
cannot do through the dashboard. Most can still be done by hand in the
**Terminal** panel; type `help` there.

## In the menu

Beyond I2C, SPI and UART, a connected Bit Pirate adds its own modes to the
left menu, each a panel of one-click actions that shows the board's reply
as it printed it. Every action sends its command with all its arguments
filled in, so the board never stops to ask.

**Buses**

- **1-Wire** (data on loom IO0, GPIO13): find devices, ping, read the ROM, read a
  DS18B20's temperature, sniff the line.
- **DIO**, any header pin by hand: read, set high, low, input or output,
  pull-up, pull-down, PWM, measure a frequency, pulse, drive a servo, reset.
- **JTAG**: find which header pins a target's SWD or JTAG port is on, and
  its IDCODE. It scans all eight header pins.

**Wireless**

- **Wi-Fi**: scan for networks, status, connect, disconnect, ping a host.
- **Bluetooth**: scan for LE devices, status.

**On the shared panels**

- **I2C** gains Identify, Discovery, Dump, Recover the bus and Sniff.
- **UART** gains Find the baud rate (`autobaud`), which saves the rate it
  finds.

Each panel's guide link opens its page of the
**ESP32 Bit Pirate wiki**, imported into this app.

Everything else stays in the **Terminal** panel: the other modes (most need
an add-on module), the interactive shells (`eeprom`, `smartcard`,
`wizard`), the USB adapter modes, and the commands that jam, flood or spoof
other people's equipment. Type `mode` (or `m`) there to pick a mode and
`help` for its commands.

### Everywhere

- [General commands](bitpirate-wiki/99-general.md): `mode`, `system`,
  `profile` (save settings), `logic` and `analogic` (a terminal logic
  analyser and voltmeter), `listen`, `wizard`.
- [Instruction syntax](bitpirate-wiki/99-instructions.md): the Bus
  Pirate-style `[ 0x.. r:N ]` sequences, also used by this dashboard.
- [LittleFS](bitpirate-wiki/99-littlefs.md), [Python scripts](bitpirate-wiki/99-python.md),
  [USB adapters](bitpirate-wiki/99-adapters.md) and the
  [Pirate Assistant](bitpirate-wiki/99-assistant.md).

### Pins outside the dashboard

The dashboard puts I2C, SPI, UART, 1-Wire and JTAG on the dock's header
(see [Pins](#pins-the-bit-pirate-dock)), and DIO offers header pins only.
A mode started from the Terminal begins on the firmware's own default
pins, and many are not on the header. In that mode, type `config` and give
it header pins by GPIO number: loom IO0–IO7 are GPIO 13, 12, 11, 10, 18,
17, 16, 15. Wi-Fi,
Bluetooth and USB need no header pins.

The dock's slide switch still sets the voltage on the header. A module wired
to the DevKit directly gets 3.3V logic with no protection.

## The Web CLI (its browser terminal)

The firmware can serve its terminal to a browser over Wi-Fi. It runs that
**instead of** the USB terminal, choosing at power-up, so while you use the
Web CLI this app cannot drive the board.

1. **Save your Wi-Fi once, from this app.** Open **Wi-Fi → Connect**, choose
   **A new network**, and give its name and password. The firmware keeps them,
   and the address it was given appears at the top of the app as **Web CLI
   after a reset: …**. After that, Connect with **The saved network** (the
   default) joins it again with no typing.
   If a connect says "Connection failed", try once more: the firmware gives
   no reason, and a second try often works.
2. **Switch to Web CLI mode.** In **Wi-Fi**, press **Switch to Web CLI**.
   The board restarts on the saved network, the app lets go of USB, and
   once the board's page answers (about 15 seconds) the top of the app shows
   **Web CLI: http://…** as a link. This needs the firmware with
   `webui start` (`firmware/bitpirate-1.8-webui-start.patch`, built into the
   app's firmware release); on other firmware the app says so.
   Without it, or for the hotspot: press reset without holding the button,
   then within 3 seconds **short-press** it to join your Wi-Fi, or **hold**
   it for the board's own hotspot.
3. **Watch the LED:** white is connecting, green is ready, blue means no
   Wi-Fi is saved, red means it failed.
4. **Open the address.** It's the one at the top of the app. While the
   board is still on USB it shows as plain text, *Web CLI after a reset*;
   once the board has left USB it becomes a link, marked *last seen*. On the
   hotspot it's always http://192.168.4.1. Give it about 10 seconds after
   the green LED: the board starts its web server before its page, and
   until then it answers "Nothing matches the given URI". Reload.
5. **Back to this app:** reset without pressing the button, then Connect.
   Switch to Web CLI lasts one boot only, so a reset always comes back to USB.

The app remembers that address across restarts, in `~/BusPirate/web-cli.json`,
so it is still there the next time you open it. The address is the one your router gave the board last time. If the router
hands out a different one, Wi-Fi → Status (back on USB) shows the new one,
and the top of the app follows. Avoid the Wi-Fi commands (scan, connect,
disconnect) from inside the Web CLI: they drop its own connection.

## Pins: the Bit Pirate Dock

The dashboard expects the DevKit in an
[ESP32 Bit Pirate Dock](https://github.com/AndreiVladescu/ESP32-Bit-Pirate-Hardware).
Its 10-pin header follows the Bus Pirate 6: a Bus Pirate 6 cable plugs in
with its VOUT wire on VIO and GND on GND, which puts IO0–IO7 on GPIO13, 12,
11, 10, 18, 17, 16 and 15. IO0 is next to VIO. Each time the
dashboard enters a mode it sets the firmware's pins to the Bus Pirate 6
layout of that header. The dashboard names the pins by loom label, with the
GPIO in brackets:

| Bus | Signal | Loom wire (GPIO) |
|---|---|---|
| I2C | SDA / SCL | IO0 (GPIO13) / IO1 (GPIO12) |
| SPI | MISO / CS / CLK / MOSI | IO4 (GPIO18) / IO5 (GPIO17) / IO6 (GPIO16) / IO7 (GPIO15) |
| UART | TX / RX | IO4 (GPIO18) / IO5 (GPIO17) |
| 1-Wire | data | IO0 (GPIO13) |

The firmware's own s3-devkit defaults (I2C 6 / 7, SPI CS 10 / CLK 12 /
MISO 11 / MOSI 13, UART RX 17 / TX 18) are overridden: GPIO6 and 7 are not on
the dock's header, and the rest would not match a Bus Pirate 6 cable. The dock's slide switch sets 5V, 3V3 or 1V8 for VIO and
its level shifters.

## What happens underneath

The dashboard types commands and reads the replies, the way you would at the
board's prompt:

- **Entering a mode:** `m i2c`. The first time after boot, the firmware asks
  its pin and speed questions. The pins get the dock's layout and the rest
  keep their settings. On a later entry the pins are set with `config`,
  once per connection.
- **Changing speed or baud:** `config`. Only the setting that changed is
  answered; every other question keeps its value.
- **I2C scan:** `scan`.
- **Pull-ups:** `P` and `p`.
- **Transfers:** the firmware's `[ ... ]` instructions. `[0x68 0x00 r:8]`
  writes register 0x00 to the device at 7-bit address 0x68 and reads 8 bytes
  after a repeated start.
- **Watching a UART:** its `read` command, stopped with Enter.

Nothing is ever sent that a Bus Pirate would need, such as the nulls that
enter binary mode or the 0x0F reset. Disconnecting leaves the board in HiZ
(`m hiz`) with every pin released.

## Verified so far

Everything above is written from the firmware's source (v1.7, `pioarduino`
branch) and tested against a simulator built from that source. It has not
yet met a real board; see the checklist in
[troubleshooting](troubleshooting.md).
