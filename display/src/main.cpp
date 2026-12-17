// Bit Pirate touch screen: wiring help in the BP6 loom colours, and HiZ.
//
// The link (plan "Link protocol") arrives here on the USB serial port for
// now, so the screens can be driven from the Mac; the header UART to the
// Bit Pirate comes with plan Task 6.

#include <Arduino.h>
#include <lvgl.h>

#include "core/LinkParser.h"
#include "core/ScreenState.h"
#include "hw/Board.h"
#include "ui/Screens.h"

namespace {

core::LinkParser usbParser;
core::ScreenState state;

lv_disp_draw_buf_t drawBuf;
lv_color_t buf1[board::WIDTH * 40];
lv_disp_drv_t dispDrv;
lv_indev_drv_t indevDrv;

void flush(lv_disp_drv_t* drv, const lv_area_t* area, lv_color_t* pixels) {
    const uint32_t w = area->x2 - area->x1 + 1, h = area->y2 - area->y1 + 1;
    board::gfx().draw16bitRGBBitmap(area->x1, area->y1, reinterpret_cast<uint16_t*>(&pixels->full), w, h);
    lv_disp_flush_ready(drv);
}

void readTouch(lv_indev_drv_t*, lv_indev_data_t* data) {
    int x, y;
    if (touch::read(x, y)) {
        data->point.x = x;
        data->point.y = y;
        data->state = LV_INDEV_STATE_PR;
    } else {
        data->state = LV_INDEV_STATE_REL;
    }
}

void send(const char* line) {
    Serial.print(line);
    Serial.print('\n');
}

}  // namespace

void setup() {
    Serial.begin(115200);
    board::begin();

    lv_init();
    lv_disp_draw_buf_init(&drawBuf, buf1, nullptr, board::WIDTH * 40);
    lv_disp_drv_init(&dispDrv);
    dispDrv.hor_res = board::WIDTH;
    dispDrv.ver_res = board::HEIGHT;
    dispDrv.flush_cb = flush;
    dispDrv.draw_buf = &drawBuf;
    lv_disp_drv_register(&dispDrv);

    lv_indev_drv_init(&indevDrv);
    indevDrv.type = LV_INDEV_TYPE_POINTER;
    indevDrv.read_cb = readTouch;
    lv_indev_drv_register(&indevDrv);

    ui::begin(state, send);
    send("BP1|HELLO");
}

void loop() {
    const uint32_t now = millis();
    while (Serial.available()) {
        if (auto msg = usbParser.feed(static_cast<char>(Serial.read()))) state.onMsg(*msg, now);
    }
    state.tick(now);

    // Until the Bit Pirate answers, ask it for its state every 5 s.
    static uint32_t lastHello = 0;
    if (!state.linked() && now - lastHello >= 5000) {
        lastHello = now;
        send("BP1|HELLO");
    }

    lv_timer_handler();
    ui::refresh();
    delay(5);
}
