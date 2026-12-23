#include "core/Orientation.h"

#include <cmath>

namespace core {

Orientation::Rot Orientation::update(float ax, float ay, float az, uint32_t nowMs) {
    const float a = std::fabs(ax), b = std::fabs(ay);
    if (std::fabs(az) > FLAT_G || std::fmax(a, b) < TILT_G || std::fabs(a - b) < CLEAR_G) {
        pending = false;  // flat, barely tilted or halfway: keep what we have
        return rot;
    }
    const Rot seen = a > b ? (ax > 0 ? Landscape : LandscapeFlipped)
                           : (ay > 0 ? Portrait : PortraitFlipped);
    if (!pending || seen != candidate) {
        pending = true;
        candidate = seen;
        since = nowMs;
    }
    if (nowMs - since >= HOLD_MS) rot = candidate;
    return rot;
}

}  // namespace core
