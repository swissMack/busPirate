#pragma once

// The Waveshare ESP32-S3-Touch-LCD-2: ST7789 on SPI, CST816D touch on I2C.
// Pins: docs/bitpirate-touch-display-board.md

#include <Arduino_GFX_Library.h>

namespace board {

constexpr int WIDTH = 320, HEIGHT = 240;  // landscape (rotations 1, 3); portrait swaps them

void begin();
Arduino_GFX& gfx();

}  // namespace board

namespace touch {

// Screen coordinates of the finger, if one is down. The CST816D reports
// portrait 240x320; mapped to landscape as confirmed on the real screen
// (2026-12-17): x = raw y, y = 239 - raw x.
bool read(int& x, int& y);

// Arduino_GFX rotation 0-3; each turns the mapping above by 90 degrees.
void setRotation(int rotation);

}  // namespace touch
