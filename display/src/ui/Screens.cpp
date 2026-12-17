#include "ui/Screens.h"

#include <lvgl.h>

#include <string>

#include "ui/Theme.h"

namespace ui {
namespace {

core::ScreenState* st = nullptr;
SendFn sendLine = nullptr;
std::string shown;  // signature of what is on screen
bool dirty = true;

constexpr lv_coord_t W = 320, H = 240, BAR = 46, MARGIN = 8;

// -- events (state changes only) ----------------------------------------------

void onHiz(lv_event_t*) {
    if (st->tapHiz() && sendLine) sendLine("BP1|HIZ");
    dirty = true;
}
void onPick(lv_event_t* e) {
    st->pickMode(static_cast<const char*>(lv_event_get_user_data(e)));
    dirty = true;
}
void onBoard(lv_event_t*) { st->showOverview(); dirty = true; }
void onModes(lv_event_t*) { st->showPick(); dirty = true; }
void onNext(lv_event_t*) { st->next(); dirty = true; }
void onBack(lv_event_t*) { st->back(); dirty = true; }
void onGesture(lv_event_t*) {
    lv_dir_t dir = lv_indev_get_gesture_dir(lv_indev_get_act());
    if (dir == LV_DIR_LEFT) st->next();
    else if (dir == LV_DIR_RIGHT) st->back();
    dirty = true;
}

// -- pieces ---------------------------------------------------------------------

std::string linkText() {
    if (!st->linked()) return "No Bit Pirate";
    const auto& c = st->connection();
    if (c.empty()) return "Bit Pirate linked";
    if (c[0] == "WIFI" && c.size() > 1) return "Wi-Fi " + c[1];
    return c[0];
}

// Title and link status on the left, [Modes] (optional) and HiZ on the right.
void topBar(lv_obj_t* scr, const std::string& title, bool modesButton) {
    lv_obj_t* t = label(scr, title.c_str(), &lv_font_montserrat_20, TEXT);
    lv_obj_set_pos(t, MARGIN, 3);
    lv_obj_t* s = label(scr, linkText().c_str(), &lv_font_montserrat_14,
                        st->linked() ? MUTED : 0xFF8A80);
    lv_obj_set_pos(s, MARGIN, 26);

    lv_obj_t* hiz = button(scr, "HiZ", 64, 40, HIZ_RED, onHiz, nullptr);
    lv_obj_align(hiz, LV_ALIGN_TOP_RIGHT, -4, 3);
    if (modesButton) {
        lv_obj_t* m = button(scr, "Modes", 84, 40, BUTTON, onModes, nullptr);
        lv_obj_align(m, LV_ALIGN_TOP_RIGHT, -74, 3);
    }
}

void drawPick(lv_obj_t* scr) {
    topBar(scr, "Pick a mode", false);
    const lv_coord_t bw = 148, bh = 54;
    int i = 0;
    for (const auto& g : wiring::GUIDES) {
        lv_obj_t* b = button(scr, g.title, bw, bh, BUTTON, onPick, const_cast<char*>(g.mode));
        lv_obj_set_pos(b, MARGIN + (i % 2) * (bw + 8), BAR + 6 + (i / 2) * (bh + 7));
        ++i;
    }
    std::string board = st->boardMode().empty() ? "Board" : "Board: " + st->boardMode();
    lv_obj_t* b = button(scr, board.c_str(), bw, bh, 0x1B5E20, onBoard, nullptr);
    lv_obj_set_pos(b, MARGIN + (i % 2) * (bw + 8), BAR + 6 + (i / 2) * (bh + 7));
}

void drawGuide(lv_obj_t* scr) {
    const auto* g = st->guide();
    const auto& step = st->step();
    char title[48];
    snprintf(title, sizeof title, "%s - wire %u of %u", g->title,
             (unsigned)st->guideStep() + 1, (unsigned)g->count);
    topBar(scr, title, true);

    const wiring::LoomWire* wire = loomByIo(step.io);
    lv_obj_t* band = wireBand(scr, wire, step.io, "", true, W - 2 * MARGIN, 58, &lv_font_montserrat_28);
    lv_obj_set_pos(band, MARGIN, BAR + 6);

    std::string where = std::string(step.io) + "  " LV_SYMBOL_RIGHT "  " + step.target + " on the target";
    lv_obj_t* w = label(scr, where.c_str(), &lv_font_montserrat_20, TEXT);
    lv_obj_set_pos(w, MARGIN, BAR + 72);

    lv_obj_t* note = label(scr, step.note, &lv_font_montserrat_16, MUTED);
    lv_obj_set_width(note, W - 2 * MARGIN);
    lv_label_set_long_mode(note, LV_LABEL_LONG_WRAP);
    lv_obj_set_pos(note, MARGIN, BAR + 100);

    lv_obj_t* back = button(scr, LV_SYMBOL_LEFT " back", 140, 44, BUTTON, onBack, nullptr);
    lv_obj_align(back, LV_ALIGN_BOTTOM_LEFT, MARGIN, -6);
    bool last = st->guideStep() + 1 >= g->count;
    lv_obj_t* next = button(scr, last ? "done " LV_SYMBOL_OK : "next " LV_SYMBOL_RIGHT, 140, 44,
                            0x1565C0, onNext, nullptr);
    lv_obj_align(next, LV_ALIGN_BOTTOM_RIGHT, -MARGIN, -6);
}

void drawOverview(lv_obj_t* scr) {
    std::string title = st->boardMode().empty() ? "Board: no mode yet" : "Board: " + st->boardMode();
    if (st->overviewPages() > 1)
        title += " (" + std::to_string(st->overviewPage() + 1) + "/" + std::to_string(st->overviewPages()) + ")";
    topBar(scr, title, true);

    auto rows = st->overviewRows();
    const size_t first = st->overviewPage() * core::ROWS_PER_PAGE;
    const lv_coord_t bw = 148, bh = 30;
    for (size_t i = 0; i < core::ROWS_PER_PAGE && first + i < rows.size(); ++i) {
        const auto& r = rows[first + i];
        std::string io = r.wire ? r.wire->io : "GPIO " + std::to_string(r.gpio);
        // GND and VOUT are always wired; an IO is dimmed when the mode does not use it.
        bool used = !r.signal.empty() || (r.wire && r.wire->gpio < 0);
        lv_obj_t* band = wireBand(scr, r.wire, io.c_str(), r.signal.c_str(), used, bw, bh,
                                  &lv_font_montserrat_16, false);
        lv_obj_set_pos(band, MARGIN + (i / 5) * (bw + 8), BAR + 4 + (i % 5) * (bh + 7));
    }
}

// End of a guide: that guide's pins on the loom, and how the board compares.
void drawWired(lv_obj_t* scr) {
    topBar(scr, std::string(st->guide()->title) + " wiring", true);
    auto rows = st->wiredRows();
    const lv_coord_t bw = 148, bh = 26;
    for (size_t i = 0; i < rows.size() && i < 10; ++i) {
        const auto& r = rows[i];
        bool used = !r.signal.empty();
        lv_obj_t* band = wireBand(scr, r.wire, r.wire->io, r.signal.c_str(), used, bw, bh,
                                  &lv_font_montserrat_16, false);
        lv_obj_set_pos(band, MARGIN + (i / 5) * (bw + 8), BAR + 4 + (i % 5) * (bh + 5));
    }
    std::string status = st->boardStatus();
    bool ok = status.find(" - matches") != std::string::npos;
    lv_obj_t* l = label(scr, status.c_str(), &lv_font_montserrat_16, ok ? 0x43A047 : 0xFDD835);
    lv_obj_set_width(l, W - 2 * MARGIN);
    lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
    lv_obj_set_pos(l, MARGIN, BAR + 4 + 5 * (bh + 5) + 2);
}

void drawMessage(lv_obj_t* scr, const std::string& title, const std::string& body, bool ok) {
    topBar(scr, title, false);
    lv_obj_t* b = label(scr, body.c_str(), &lv_font_montserrat_20, TEXT);
    lv_obj_set_width(b, W - 2 * MARGIN);
    lv_label_set_long_mode(b, LV_LABEL_LONG_WRAP);
    lv_obj_set_pos(b, MARGIN, BAR + 14);
    if (ok) {
        lv_obj_t* o = button(scr, "OK", 140, 44, 0x1565C0, onNext, nullptr);
        lv_obj_align(o, LV_ALIGN_BOTTOM_MID, 0, -6);
    } else {
        lv_obj_t* b2 = button(scr, LV_SYMBOL_LEFT " back", 140, 44, BUTTON, onBack, nullptr);
        lv_obj_align(b2, LV_ALIGN_BOTTOM_MID, 0, -6);
    }
}

std::string signature() {
    std::string s = std::to_string(static_cast<int>(st->screen())) + "|" + st->boardMode() + "|" +
                    std::to_string(st->guideStep()) + "|" + std::to_string(st->overviewPage()) + "|" +
                    (st->linked() ? "L" : "-") + linkText() + "|";
    if (st->guide()) s += st->guide()->mode;
    for (const auto& p : st->pins()) s += "|" + p.signal + std::to_string(p.gpio);
    for (const auto& a : st->adapter()) s += "|" + a;
    return s;
}

}  // namespace

void begin(core::ScreenState& state, SendFn send) {
    st = &state;
    sendLine = send;
    lv_obj_t* scr = lv_scr_act();
    lv_obj_set_style_bg_color(scr, lv_color_hex(wiring::BACKGROUND), 0);
    lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(scr, onGesture, LV_EVENT_GESTURE, nullptr);
    dirty = true;
}

void refresh() {
    std::string sig = signature();
    if (!dirty && sig == shown) return;
    dirty = false;
    shown = sig;
    lv_obj_t* scr = lv_scr_act();
    lv_obj_clean(scr);
    switch (st->screen()) {
        case core::Screen::Pick: drawPick(scr); break;
        case core::Screen::Guide: drawGuide(scr); break;
        case core::Screen::Overview: drawOverview(scr); break;
        case core::Screen::Wired: drawWired(scr); break;
        case core::Screen::HizPending:
            drawMessage(scr, "HiZ", "HiZ requested - applied when the current command ends.\nBack leaves this screen; HiZ still goes out.", false);
            break;
        case core::Screen::HizDone:
            drawMessage(scr, "HiZ", "HiZ - pins released.\nVIO is set by the dock's switch.", true);
            break;
        case core::Screen::Adapter: {
            const auto& a = st->adapter();
            std::string body;
            for (size_t i = 1; i < a.size(); ++i) body += a[i] + "\n";
            drawMessage(scr, a.empty() ? "Adapter" : a[0], body, true);
            break;
        }
    }
}

}  // namespace ui
