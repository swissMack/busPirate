#include "hw/Link.h"

#include <Arduino.h>

#include "core/LinkParser.h"

namespace {

core::LinkParser usbParser, headerParser;
constexpr bool HEADER = LINK_RX >= 0 && LINK_TX >= 0;

void drain(Stream& port, core::LinkParser& parser, core::ScreenState& state, uint32_t nowMs) {
    // Bounded, so a flood of bytes cannot starve the screen.
    for (int n = 0; n < 512 && port.available(); ++n) {
        if (auto msg = parser.feed(static_cast<char>(port.read()))) state.onMsg(*msg, nowMs);
    }
}

}  // namespace

namespace bplink {

void begin() {
    if (HEADER) Serial1.begin(115200, SERIAL_8N1, LINK_RX, LINK_TX);
}

void poll(core::ScreenState& state, uint32_t nowMs) {
    drain(Serial, usbParser, state, nowMs);
    if (HEADER) drain(Serial1, headerParser, state, nowMs);
}

void send(const char* line) {
    Serial.print(line);
    Serial.print('\n');
    if (HEADER) {
        Serial1.print(line);
        Serial1.print('\n');
    }
}

bool headerOn() { return HEADER; }

}  // namespace bplink
