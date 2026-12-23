#pragma once

// Draws core::ScreenState with LVGL and turns taps and swipes into its
// methods. Callbacks only change the state; refresh() redraws, outside any
// LVGL event, when what is shown has changed.

#include "core/ScreenState.h"

namespace ui {

using SendFn = void (*)(const char* line);

void begin(core::ScreenState& state, SendFn send);
void refresh();  // call from loop() after lv_timer_handler()
// The screen turned: draw again at the new width and height.
void relayout();

}  // namespace ui
