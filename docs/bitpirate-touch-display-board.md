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

With no camera fitted, the camera GPIOs are free for our use. Which of them
reach the 22-pin header must be read off the board's silkscreen before
wiring (pinout is only published as an image) — confirm by printed label.

## What it means for the Bit Pirate screen

- Plenty of headroom: 8 MB PSRAM holds two full 240×320 frame buffers;
  LVGL v8.4 + Arduino_GFX is Waveshare's tested stack (their examples).
- Touch is one finger with gestures (swipe), so big buttons, no pinch.
- Rotation is free (portrait 240×320 or landscape 320×240).
- The IMU could auto-rotate the screen; the battery port lets it run untethered.
- Link to the Bit Pirate: a UART on two free header GPIOs + GND, 3.3 V both sides.
