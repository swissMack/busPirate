#pragma once

// The look of the Bit Pirate touch screen: loom-colour bands, buttons.

#include <lvgl.h>

#include "generated/WiringTables.h"

namespace ui {

constexpr uint32_t TEXT = 0xFFFFFF;
constexpr uint32_t MUTED = 0x9AA4B2;
constexpr uint32_t HIZ_RED = 0xC62828;
constexpr uint32_t BUTTON = 0x263040;
constexpr uint32_t OFF_LOOM = 0x37474F;  // a wire that is not on the loom (5V, GPIO 6…)

// A wire as the BP6 shows it: a band filled in the loom colour with the IO
// name, the signal and the colour's name in words. `wire` null: off the loom,
// drawn neutral with `io` as its name. `used` false: dimmed, no signal.
// `colourName` false (compact pages): the fill alone shows the colour.
lv_obj_t* wireBand(lv_obj_t* parent, const wiring::LoomWire* wire, const char* io,
                   const char* signal, bool used, lv_coord_t w, lv_coord_t h,
                   const lv_font_t* font,
                   bool colourName = true);

// A button with a label; `colour` its fill.
lv_obj_t* button(lv_obj_t* parent, const char* text, lv_coord_t w, lv_coord_t h,
                 uint32_t colour, lv_event_cb_t onClick, void* userData);

// A plain label.
lv_obj_t* label(lv_obj_t* parent, const char* text, const lv_font_t* font, uint32_t colour);

// The loom wire named io ("IO0", "GND", "VOUT"), or nullptr.
const wiring::LoomWire* loomByIo(const char* io);

}  // namespace ui
