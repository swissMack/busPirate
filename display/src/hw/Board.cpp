#include "hw/Board.h"

#include <Wire.h>

namespace {

constexpr int LCD_SCLK = 39, LCD_MOSI = 38, LCD_MISO = 40, LCD_DC = 42, LCD_CS = 45, LCD_BL = 1;
constexpr int TP_SDA = 48, TP_SCL = 47;
constexpr uint8_t TP_ADDR = 0x15;

Arduino_DataBus* bus = new Arduino_ESP32SPI(LCD_DC, LCD_CS, LCD_SCLK, LCD_MOSI, LCD_MISO);
Arduino_GFX* display = new Arduino_ST7789(bus, -1 /* RST */, 1 /* landscape */, true /* IPS */, 240, 320);

}  // namespace

namespace board {

void begin() {
    pinMode(LCD_BL, OUTPUT);
    digitalWrite(LCD_BL, HIGH);
    display->begin();
    display->fillScreen(0x0000);
    Wire.begin(TP_SDA, TP_SCL);
}

Arduino_GFX& gfx() { return *display; }

}  // namespace board

namespace touch {

namespace {
int rot = 1;
}

void setRotation(int rotation) { rot = rotation; }

bool read(int& x, int& y) {
    // From register 0x01: gesture, finger count, X (12 bit), Y (12 bit).
    Wire.beginTransmission(TP_ADDR);
    Wire.write(0x01);
    if (Wire.endTransmission(false) != 0) return false;
    if (Wire.requestFrom(TP_ADDR, (uint8_t)6) != 6) return false;
    uint8_t b[6];
    for (auto& v : b) v = Wire.read();
    if (b[1] == 0) return false;
    const int rx = ((b[2] & 0x0F) << 8) | b[3];
    const int ry = ((b[4] & 0x0F) << 8) | b[5];
    // Raw is portrait 240x320 (rotation 0); rotation 1 confirmed on the screen.
    int w = board::HEIGHT, h = board::WIDTH;  // portrait
    switch (rot) {
        case 0: x = rx;        y = ry;        break;
        case 2: x = 239 - rx;  y = 319 - ry;  break;
        case 3: x = 319 - ry;  y = rx;        w = board::WIDTH; h = board::HEIGHT; break;
        default: x = ry;       y = 239 - rx;  w = board::WIDTH; h = board::HEIGHT; break;
    }
    if (x < 0) x = 0;
    if (x >= w) x = w - 1;
    if (y < 0) y = 0;
    if (y >= h) y = h - 1;
    return true;
}

}  // namespace touch
