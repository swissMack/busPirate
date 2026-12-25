// Bit Pirate touch screen: wiring help in the BP6 loom colours, and HiZ.
//
// The link (plan "Link protocol") arrives on USB serial (the Mac simulator)
// and on the header UART to the Bit Pirate: hw/Link.

#include <Arduino.h>
#include <lvgl.h>

#include "core/Orientation.h"
#include "core/ScreenState.h"
#include "hw/Board.h"
#include "hw/Imu.h"
#include "hw/Link.h"
#include "ui/Screens.h"

namespace {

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

void send(const char* line) { bplink::send(line); }

core::Orientation orientation;  // starts in portrait

// Turn the picture, the touch map and LVGL's size to a rotation.
void applyRotation(int rotation) {
    board::gfx().setRotation(rotation);
    touch::setRotation(rotation);
    const bool portrait = rotation % 2 == 0;
    dispDrv.hor_res = portrait ? board::HEIGHT : board::WIDTH;
    dispDrv.ver_res = portrait ? board::WIDTH : board::HEIGHT;
}

}  // namespace

void setup() {
    Serial.begin(115200);
    board::begin();

    lv_init();
    lv_disp_draw_buf_init(&drawBuf, buf1, nullptr, board::WIDTH * 40);
    lv_disp_drv_init(&dispDrv);
    applyRotation(orientation.current());  // portrait until the board is tilted
    dispDrv.flush_cb = flush;
    dispDrv.draw_buf = &drawBuf;
    lv_disp_drv_register(&dispDrv);

    lv_indev_drv_init(&indevDrv);
    indevDrv.type = LV_INDEV_TYPE_POINTER;
    indevDrv.read_cb = readTouch;
    lv_indev_drv_register(&indevDrv);

    ui::begin(state, send);
    imu::begin();
    bplink::begin();
    send("BP1|HELLO");
}

void loop() {
    const uint32_t now = millis();
    bplink::poll(state, now);
    state.tick(now);

    // Until the Bit Pirate answers, ask it for its state every 5 s.
    static uint32_t lastHello = 0;
    if (!state.linked() && now - lastHello >= 5000) {
        lastHello = now;
        send("BP1|HELLO");
    }

    // Turn the picture with the board (all four ways), every 100 ms.
    static uint32_t lastImu = 0;
    if (now - lastImu >= 100) {
        lastImu = now;
        float ax, ay, az;
        if (imu::readAccel(ax, ay, az)) {
            const int before = orientation.current();
            const int after = orientation.update(ax, ay, az, now);
            if (after != before) {
                applyRotation(after);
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
