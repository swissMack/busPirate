#pragma once

// Which way round the screen is, from the accelerometer (in g); all four
// ways (owner, 2026-12-17: "lets try portrait too").
// ax: gravity along the screen's short side (+: landscape, right way up),
// ay: gravity along its long side (+: portrait). The screen turns when one
// axis is past 0.5 g, clearly stronger than the other (by 0.2 g), the same
// way for 1 s without a break. Lying flat (|az| > 0.85 g) keeps the last
// rotation. It starts in portrait. Axes and signs are fixed in hw/Imu.

#include <cstdint>

namespace core {

class Orientation {
public:
    enum Rot { Portrait = 0, Landscape = 1, PortraitFlipped = 2, LandscapeFlipped = 3 };  // Arduino_GFX rotations

    Rot update(float ax, float ay, float az, uint32_t nowMs);
    Rot current() const { return rot; }

private:
    Rot rot = Portrait;  // starts upright (owner, 2026-12-25)
    bool pending = false;
    Rot candidate = Portrait;
    uint32_t since = 0;
};

constexpr float TILT_G = 0.5f;
constexpr float FLAT_G = 0.85f;
constexpr float CLEAR_G = 0.2f;
constexpr uint32_t HOLD_MS = 1000;

}  // namespace core
