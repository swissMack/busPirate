// Colour test for the Bit Pirate touch screen (plan Task 4, first step).
//
// Shows the 10 Bus Pirate 6 loom wires as bands, in header order (VOUT at the
// top, GND at the bottom), each labelled with its IO name and colour name,
// using the shades generated into WiringTables.h. Prints touches on USB.
//
// Live tuning over the USB serial port (115200), one command per line:
//   set <colour> <RRGGBB>   e.g. "set brown 6D4C41": redraw with that shade
//   list                    print the current shades
//   reset                   back to the generated shades
//   touch                   touch test: 5 targets turn green when tapped
//   bands                   back to the colour bands
//   map <0-3>               how raw touch lines up with the landscape screen
// Final values go into SHADES in scripts/gen_display_tables.py.

#include <Arduino.h>
#include <Arduino_GFX_Library.h>
#include <Wire.h>

#include "generated/WiringTables.h"

namespace {

// Pins: docs/bitpirate-touch-display-board.md
constexpr int LCD_SCLK = 39, LCD_MOSI = 38, LCD_MISO = 40, LCD_DC = 42, LCD_CS = 45, LCD_BL = 1;
constexpr int TP_SDA = 48, TP_SCL = 47;
constexpr uint8_t TP_ADDR = 0x15;

Arduino_DataBus* bus = new Arduino_ESP32SPI(LCD_DC, LCD_CS, LCD_SCLK, LCD_MOSI, LCD_MISO);
Arduino_GFX* gfx = new Arduino_ST7789(bus, -1 /* RST */, 1 /* landscape */, true /* IPS */, 240, 320);

constexpr size_t N = sizeof(wiring::LOOM) / sizeof(wiring::LOOM[0]);
// Header order, top to bottom: VOUT, IO0..IO7, GND.
constexpr size_t ORDER[N] = {9, 0, 1, 2, 3, 4, 5, 6, 7, 8};
uint32_t shade[N];
uint16_t to565(uint32_t rgb);
bool touchTest = false;
int mapMode = 0;  // 0 confirmed on the real screen 2026-12-17: corners and dots land under the finger

// The CST816D reports portrait 240x320; the screen runs landscape 320x240.
void mapTouch(int rx, int ry, int& sx, int& sy) {
    switch (mapMode) {
        case 0: sx = ry;       sy = 239 - rx; break;
        case 1: sx = 319 - ry; sy = rx;       break;
        case 2: sx = ry;       sy = rx;       break;
        default: sx = 319 - ry; sy = 239 - rx; break;
    }
}

constexpr int T = 44;  // target size
const int TARGETS[5][2] = {{0, 0}, {320 - T, 0}, {0, 240 - T}, {320 - T, 240 - T}, {160 - T / 2, 120 - T / 2}};
bool hit[5];

void drawTargets() {
    gfx->fillScreen(to565(wiring::BACKGROUND));
    for (int i = 0; i < 5; ++i) {
        if (hit[i]) gfx->fillRect(TARGETS[i][0], TARGETS[i][1], T, T, to565(0x43A047));
        gfx->drawRect(TARGETS[i][0], TARGETS[i][1], T, T, to565(0xFFFFFF));
    }
    gfx->setTextColor(to565(0xFFFFFF));
    gfx->setTextSize(1);
    gfx->setCursor(70, 225);
    gfx->printf("touch test - map %d", mapMode);
}

void onTouch(int rx, int ry) {
    int sx, sy;
    mapTouch(rx, ry, sx, sy);
    Serial.printf("touch raw x=%d y=%d -> screen x=%d y=%d\n", rx, ry, sx, sy);
    if (!touchTest) return;
    gfx->fillCircle(sx, sy, 3, to565(0xE53935));
    for (int i = 0; i < 5; ++i) {
        if (sx >= TARGETS[i][0] && sx < TARGETS[i][0] + T && sy >= TARGETS[i][1] && sy < TARGETS[i][1] + T && !hit[i]) {
            hit[i] = true;
            gfx->fillRect(TARGETS[i][0], TARGETS[i][1], T, T, to565(0x43A047));
            gfx->drawRect(TARGETS[i][0], TARGETS[i][1], T, T, to565(0xFFFFFF));
        }
    }
}

uint16_t to565(uint32_t rgb) {
    return ((rgb >> 8) & 0xF800) | ((rgb >> 5) & 0x07E0) | ((rgb >> 3) & 0x001F);
}

// Black or white text, whichever contrasts more (same rule as the generator).
uint32_t textFor(uint32_t rgb) {
    auto ch = [](uint32_t c) {
        float v = c / 255.0f;
        return v <= 0.03928f ? v / 12.92f : powf((v + 0.055f) / 1.055f, 2.4f);
    };
    float lum = 0.2126f * ch((rgb >> 16) & 0xFF) + 0.7152f * ch((rgb >> 8) & 0xFF) + 0.0722f * ch(rgb & 0xFF);
    return (lum + 0.05f) / 0.05f >= 1.05f / (lum + 0.05f) ? 0x000000 : 0xFFFFFF;
}

void drawBands() {
    const int h = gfx->height() / N;  // 24 px in landscape
    gfx->fillScreen(to565(wiring::BACKGROUND));
    for (size_t row = 0; row < N; ++row) {
        const auto& w = wiring::LOOM[ORDER[row]];
        const uint32_t rgb = shade[ORDER[row]];
        const int y = row * h;
        gfx->fillRect(2, y + 1, gfx->width() - 4, h - 2, to565(rgb));
        if (w.colour.outline != 0) gfx->drawRect(2, y + 1, gfx->width() - 4, h - 2, to565(w.colour.outline));
        gfx->setTextColor(to565(textFor(rgb)));
        gfx->setTextSize(2);
        gfx->setCursor(10, y + 5);
        gfx->print(w.io);
        gfx->setCursor(90, y + 5);
        gfx->print(w.colour.name);
        gfx->setTextSize(1);
        gfx->setCursor(240, y + 9);
        if (w.gpio >= 0) gfx->printf("GPIO %d", w.gpio);
    }
}

void resetShades() {
    for (size_t i = 0; i < N; ++i) shade[i] = wiring::LOOM[i].colour.rgb;
}

void listShades() {
    for (size_t i = 0; i < N; ++i)
        Serial.printf("%-5s %-7s %06lX\n", wiring::LOOM[i].io, wiring::LOOM[i].colour.name, (unsigned long)shade[i]);
}

void handleLine(String line) {
    line.trim();
    if (line == "list") { listShades(); return; }
    if (line == "touch") { touchTest = true; for (auto& h : hit) h = false; drawTargets(); return; }
    if (line == "bands") { touchTest = false; drawBands(); return; }
    if (line.startsWith("map ")) {
        mapMode = line.substring(4).toInt() & 3;
        for (auto& h : hit) h = false;
        if (touchTest) drawTargets();
        Serial.printf("map %d\n", mapMode);
        return;
    }
    if (line == "reset") { resetShades(); drawBands(); listShades(); return; }
    if (line.startsWith("set ")) {
        int sp = line.indexOf(' ', 4);
        String name = line.substring(4, sp);
        uint32_t rgb = strtoul(line.substring(sp + 1).c_str(), nullptr, 16);
        bool found = false;
        for (size_t i = 0; i < N; ++i)
            if (name == wiring::LOOM[i].colour.name) { shade[i] = rgb; found = true; }
        if (found) { drawBands(); Serial.printf("%s = %06lX\n", name.c_str(), (unsigned long)rgb); }
        else Serial.printf("no colour '%s'\n", name.c_str());
        return;
    }
    if (line.length()) Serial.println("commands: set <colour> <RRGGBB> | list | reset");
}

// CST816D: from register 0x01, gesture, finger count, X (12 bit), Y (12 bit).
bool readTouch(int& x, int& y, uint8_t& gesture) {
    Wire.beginTransmission(TP_ADDR);
    Wire.write(0x01);
    if (Wire.endTransmission(false) != 0) return false;
    if (Wire.requestFrom(TP_ADDR, (uint8_t)6) != 6) return false;
    uint8_t b[6];
    for (auto& v : b) v = Wire.read();
    gesture = b[0];
    if (b[1] == 0) return false;
    x = ((b[2] & 0x0F) << 8) | b[3];
    y = ((b[4] & 0x0F) << 8) | b[5];
    return true;
}

}  // namespace

void setup() {
    Serial.begin(115200);
    pinMode(LCD_BL, OUTPUT);
    digitalWrite(LCD_BL, HIGH);
    gfx->begin();
    Wire.begin(TP_SDA, TP_SCL);
    resetShades();
    drawBands();
    Serial.println("Bit Pirate loom colour test. commands: set <colour> <RRGGBB> | list | reset");
}

void loop() {
    static String line;
    while (Serial.available()) {
        char c = Serial.read();
        if (c == '\n' || c == '\r') { handleLine(line); line = ""; }
        else if (line.length() < 64) line += c;
    }
    static uint32_t last = 0;
    int x, y;
    uint8_t gesture;
    if (millis() - last > 60 && readTouch(x, y, gesture)) {
        last = millis();
        onTouch(x, y);
    }
}
