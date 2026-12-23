#pragma once

// From the Bit Pirate's live pins (PinoutTransformer lines such as
// "SDA GPIO 13") to loom wires and colours, using the generated tables.

#include <string>
#include <vector>

#include "generated/WiringTables.h"

namespace core {

struct PinRow {
    std::string signal;               // "SDA"; empty for an unused loom wire
    int gpio;                         // -1 GND, -2 VOUT, as in wiring::LOOM
    const wiring::LoomWire* wire;     // nullptr: this GPIO is not on the loom
    std::string io = "";              // off the loom: the band's label ("DevKit 5V")
};

// The mappings that name a GPIO, in the firmware's order, minus the signals
// HIDDEN for this mode. Lines without " GPIO <n>" are skipped.
std::vector<PinRow> mapPins(const std::string& mode, const std::vector<std::string>& mappings);

// The loom wire on this GPIO, or nullptr.
const wiring::LoomWire* loomWire(int gpio);

}  // namespace core
