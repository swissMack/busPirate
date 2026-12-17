#include "core/LoomMap.h"

#include <cstdlib>

namespace core {

const wiring::LoomWire* loomWire(int gpio) {
    if (gpio < 0) return nullptr;
    for (const auto& w : wiring::LOOM)
        if (w.gpio == gpio) return &w;
    return nullptr;
}

static bool hidden(const std::string& mode, const std::string& signal) {
    for (const auto& h : wiring::HIDDEN)
        if (mode == h[0] && signal == h[1]) return true;
    return false;
}

std::vector<PinRow> mapPins(const std::string& mode, const std::vector<std::string>& mappings) {
    std::vector<PinRow> rows;
    for (const auto& line : mappings) {
        size_t at = line.rfind(" GPIO ");
        if (at == std::string::npos || at == 0) continue;
        const char* num = line.c_str() + at + 6;
        char* end = nullptr;
        long gpio = std::strtol(num, &end, 10);
        // The firmware ends a cut-short list with " ..." (JTAG: at most 4 scan pins).
        if (end == num || gpio < 0 || (*end != '\0' && std::string(end) != " ...")) continue;
        std::string signal = line.substr(0, at);
        if (hidden(mode, signal)) continue;
        rows.push_back({signal, static_cast<int>(gpio), loomWire(static_cast<int>(gpio))});
    }
    return rows;
}

}  // namespace core
