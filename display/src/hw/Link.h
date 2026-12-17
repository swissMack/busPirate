#pragma once

// The BP1 link (plan "Link protocol"), on two ports at once:
// - USB serial: the Mac (scripts/display_sim.py), or a Bit Pirate's USB host
//   build later;
// - Serial1 on two header pins to the Bit Pirate (GPIO 8/9 on its side),
//   115200 8N1, 3.3 V, on the pins printed RX (GPIO 44) and TX (GPIO 43),
//   set in platformio.ini as LINK_RX / LINK_TX; -1 leaves the header off.
//   The ROM prints its boot log on TX at reset: the Bit Pirate's parser
//   drops it (not BP1 lines).
// Each port has its own parser, so bytes from one never split a line of the
// other. Lines out go to both.

#include <cstdint>

#include "core/ScreenState.h"

#ifndef LINK_RX
#define LINK_RX -1
#endif
#ifndef LINK_TX
#define LINK_TX -1
#endif

namespace bplink {

void begin();
// Feed every byte waiting on both ports into the state.
void poll(core::ScreenState& state, uint32_t nowMs);
void send(const char* line);
bool headerOn();

}  // namespace bplink
