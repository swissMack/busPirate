// Bit Pirate touch screen: wiring help in the BP6 loom colours, and HiZ.
//
// The link (plan "Link protocol") arrives here on the USB serial port for
// now, so the screens can be driven from the Mac; the header UART to the
// Bit Pirate comes with plan Task 6.

#include <Arduino.h>
#include <lvgl.h>

#include "core/LinkParser.h"
#include "core/Orientation.h"
#include "core/ScreenState.h"
#include "hw/Board.h"
#include "hw/Imu.h"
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
    imu::begin();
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

    // Turn the picture with the board (landscape only), every 100 ms.
    static core::Orientation orientation;
    static uint32_t lastImu = 0;
    if (now - lastImu >= 100) {
        lastImu = now;
        float ax, ay, az;
        if (imu::readAccel(ax, ay, az)) {
            const int before = orientation.current();
            const int after = orientation.update(ax, ay, az, now);
            if (after != before) {
                board::gfx().setRotation(after);
                touch::setRotation(after);
                const bool portrait = after % 2 == 0;
                dispDrv.hor_res = portrait ? board::HEIGHT : board::WIDTH;
                dispDrv.ver_res = portrait ? board::WIDTH : board::HEIGHT;
                lv_disp_drv_update(lv_disp_get_default(), &dispDrv);
                ui::relayout();
            }
#ifdef IMU_DEBUG
            static uint32_t lastDbg = 0;
            float x, y, z;
            if (now - lastDbg >= 500 && imu::readRaw(x, y, z)) {
                lastDbg = now;
                Serial.printf("imu %.2f %.2f %.2f rot %d\n", x, y, z, after);
            }
#endif
        }
    }

    lv_timer_handler();
    ui::refresh();
    delay(5);
}
