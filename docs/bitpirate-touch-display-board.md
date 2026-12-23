# Waveshare ESP32-S3-Touch-LCD-2 — what the board on the bench is

Read from the board itself on 2026-12-17 (USB-C to the Mac, `/dev/cu.usbmodem101`),
read-only: USB descriptor, `esptool flash-id`, boot log, partition table.
Pin numbers come from Waveshare's own examples
(github.com/waveshareteam/ESP32-S3-Touch-LCD-2), not from the board.

## Measured on the board

| Item | Value |
|---|---|
| USB | Espressif `303a:1001` "USB JTAG_serial debug unit" — the S3's built-in USB, no UART bridge |
| Chip | ESP32-S3 (QFN56) rev v0.2, dual core 240 MHz, Wi-Fi + BLE 5 |
| PSRAM | 8 MB embedded (AP_3v3) |
| Flash | 16 MB, quad, 3.3 V (manufacturer 0x20, device 0x4018) |
| MAC | b8:1f:3f:d0:ae:5c |
| Factory firmware | Arduino-ESP32 3.x on ESP-IDF v5.3.2, built 6 Jan 2025 |
| Partitions | nvs 20K, otadata 8K, app0 3 MB, app1 3 MB, ffat ~10 MB, coredump 64K |
| Boot log | `Find CST816!` (touch found); camera probe fails — no camera fitted |

Flashing: plain `esptool` over the same USB port, no BOOT button needed
(esptool resets it over USB-Serial/JTAG). The serial console is the same port.

## On-board parts and the GPIOs they use

| Part | Bus | GPIO |
|---|---|---|
| ST7789 2.0" IPS 240×320, 262K colours | SPI 80 MHz | SCLK 39, MOSI 38, MISO 40, DC 42, CS 45, RST none |
| Backlight | PWM (LEDC) | 1 |
| CST816D capacitive touch (single touch + gestures) | I2C 0x15 | SDA 48, SCL 47 |
| QMI8658 6-axis IMU | I2C 0x6B (same bus) | 48 / 47 |
| Battery voltage (MX1.25 Li-ion, ETA6098 charger) | ADC | 5 |
| TF card | SPI (shares LCD bus) | 38/39/40 + a CS |
| Camera connector (empty) | DVP | 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 21 |

With no camera fitted, the camera GPIOs are free for our use.

Headers, as printed (read off the board 2026-12-17, top to bottom with the
USB-C at the bottom):

- left: `2 4 6 16 17 18 21 8 7 10 20 19 G`
- right: `3V3 G TX RX 47 48 15 13 11 12 14 9 G VBAT`

47/48 are the touch and IMU bus, 19/20 the USB data lines: never use them.

## Link to the Bit Pirate

The pins printed **TX** (GPIO 43) and **RX** (GPIO 44): UART0's usual pins,
free because the console is on USB; the screen firmware drives them with
`Serial1`. Four wires, with the screen powered by the DevKit:

| Screen (printed) | | Bit Pirate DevKit |
|---|---|---|
| left header, bottom pin (`5V`) | ← | 5V |
| `G` | ↔ | GND |
| `RX` | ← | GPIO 8 (TX) |
| `TX` | → | GPIO 9 (RX) |

The left header's bottom pin is the screen's USB-C 5V line (Waveshare
schematic), so its regulator makes 3.3 V just as it does from USB. Never
fit the 5V wire and a USB-C cable at the same time; leave `3V3` and `VBAT`
(the battery line) free. The screen draws about 150 mA.

![Link wiring](bitpirate-touch-link-wiring.svg)

The ESP32 ROM prints its boot log on TX at reset; the Bit Pirate ignores
anything that is not a `BP1|` line.

## Size and mounting (Waveshare drawing, mm)

| | |
|---|---|
| Lens (glass) | 37.10 x 58.80, R2.60 corners, 1.10 thick |
| Visible area | 30.99 x 41.20; 3.06 from the left edge, 7.51 from the top, 10.29 from the USB end |
| PCB | 35.0 x 48.2 |
| Mounting | 4 x M2 threaded standoffs, 2.5 high, at 29.00 x 42.20 centres, 3.00 in from the edges |
| Depth | 7.20 lens to PCB back; 9.70 with the header pins |
| Headers | 2 x 14 at 2.54, rows 30.48 apart |

Waveshare's 3D model (STEP) and drawings: wiki, Resources > Project
Documents (`ESP32-S3-Touch-LCD-2_-20241108.rar`).

## What it means for the Bit Pirate screen

- Plenty of headroom: 8 MB PSRAM holds two full 240×320 frame buffers;
  LVGL v8.4 + Arduino_GFX is Waveshare's tested stack (their examples).
- Touch is one finger with gestures (swipe), so big buttons, no pinch.
- Rotation is free (portrait 240×320 or landscape 320×240).
- The IMU could auto-rotate the screen; the battery port lets it run untethered.
- Link to the Bit Pirate: a UART on two free header GPIOs + GND, 3.3 V both sides.

## Standalone checklist (no Bit Pirate)

Flash `display/` (`pio run -e waveshare-lcd2 -t upload`), then drive the
screen from the Mac with the simulator on its USB port:

```sh
.venv/bin/python scripts/display_sim.py --port /dev/cu.usbmodem2101
```

(`ls /dev/cu.usbmodem*` first: the port name changes after a replug.)

| Send | The screen should | 2026-12-17 |
|---|---|---|
| (screen first, then the simulator) | send `BP1|HELLO` every 5 s until linked | pass |
| `mode I2C` | Board: I2C, IO0 SDA orange, IO1 SCL yellow | pass |
| `mode SPI` | IO4 MISO, IO5 CS, IO6 SCLK, IO7 MOSI | pass |
| `mode UART` | IO4 TX, IO5 RX | pass |
| `mode 1WIRE` | IO0 DATA | pass |
| `mode LED` | IO7 DATA; IO6 (CLOCK, unused by WS2812) stays grey | pass |
| `mode JTAG` | one page: GND, VOUT, GPIO 4/5/6/7 SCAN (checked with stock pins 1/3/5/7) | pass |
| every guide, by tap and by swipe | walk all steps, end on "<mode> wiring" | pass |
| HiZ on Board, Pick and a guide step | simulator prints `<- BP1|HIZ`; back leaves "HiZ requested" | pass |
| `mode HIZ` after a HiZ tap | "HiZ - pins released" | pass |
| `silent`, wait 12 s | red "No Bit Pirate"; `mode I2C` brings it back | pass |
| `noise` | no change on screen | pass |
| turn the screen | follows in all four ways after ~1 s; flat keeps it | pass |

The simulator reconnects by itself if the screen resets or is replugged.
