#include "hw/Imu.h"

#include <Arduino.h>
#include <Wire.h>

namespace {

constexpr uint8_t ADDR = 0x6B;
constexpr uint8_t WHO_AM_I = 0x00, CTRL1 = 0x02, CTRL2 = 0x03, CTRL7 = 0x08, AX_L = 0x35;
constexpr float LSB_PER_G = 16384.0f;  // ±2 g

// Chip axis that points up when the landscape screen stands on its long
// edge (the screen's short side), and its sign for "right way up".
// Measured on the board 2026-12-17: chip y reads +-0.93 g standing up,
// flipping sign when turned round; chip x is the long side.
constexpr int UP_AXIS = 1;
constexpr float UP_SIGN = 1.0f;
// Along the long side (chip x), the sign for portrait rotation 0.
constexpr float LONG_SIGN = 1.0f;

bool ok = false;

bool write(uint8_t reg, uint8_t v) {
    Wire.beginTransmission(ADDR);
    Wire.write(reg);
    Wire.write(v);
    return Wire.endTransmission() == 0;
}

}  // namespace

namespace imu {

bool begin() {
    Wire.beginTransmission(ADDR);
    Wire.write(WHO_AM_I);
    if (Wire.endTransmission(false) != 0 || Wire.requestFrom(ADDR, (uint8_t)1) != 1) return ok = false;
    if (Wire.read() != 0x05) return ok = false;
    ok = write(CTRL1, 0x40)      // register address auto-increment
         && write(CTRL2, 0x06)   // ±2 g, ~117 Hz
         && write(CTRL7, 0x01);  // accelerometer on
    return ok;
}

bool readRaw(float& x, float& y, float& z) {
    if (!ok) return false;
    Wire.beginTransmission(ADDR);
    Wire.write(AX_L);
    if (Wire.endTransmission(false) != 0 || Wire.requestFrom(ADDR, (uint8_t)6) != 6) return false;
    int16_t v[3];
    for (auto& a : v) {
        const uint8_t lo = Wire.read(), hi = Wire.read();
        a = static_cast<int16_t>(lo | (hi << 8));
    }
    x = v[0] / LSB_PER_G;
    y = v[1] / LSB_PER_G;
    z = v[2] / LSB_PER_G;
    return true;
}

bool readAccel(float& ax, float& ay, float& az) {
    float r[3];
    if (!readRaw(r[0], r[1], r[2])) return false;
    ax = UP_SIGN * r[UP_AXIS];
    ay = LONG_SIGN * r[1 - UP_AXIS];
    az = r[2];
    return true;
}

}  // namespace imu
