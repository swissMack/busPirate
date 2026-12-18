#include "ui/Screens.h"

#include <lvgl.h>

#include <string>
#include <vector>

#include "ui/Theme.h"

namespace ui {
namespace {

core::ScreenState* st = nullptr;
SendFn sendLine = nullptr;
std::string shown;  // signature of what is on screen
bool dirty = true;

// Set by refresh() from the display: 320x240 landscape, 240x320 portrait.
lv_coord_t W = 320, H = 240, BAR = 46;
constexpr lv_coord_t MARGIN = 8;
bool portrait() { return W < H; }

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
    // Only sideways swipes page; up/down belongs to the mode list's scroll,
    // and the mode list has nothing to page.
    if (st->screen() == core::Screen::Pick) return;
    if (dir == LV_DIR_LEFT) st->next();
    else if (dir == LV_DIR_RIGHT) st->back();
    else return;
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

// Landscape: title and link status on the left, [Modes] (optional) and HiZ
// on the right. Portrait: link status and the buttons on top, the title
// under them across the full width.
void topBar(lv_obj_t* scr, const std::string& title, bool modesButton) {
    const bool tall = portrait();
    const lv_coord_t bh = tall ? 36 : 40, hizW = tall ? 60 : 64, modesW = tall ? 72 : 84;
    lv_obj_t* hiz = button(scr, "HiZ", hizW, bh, HIZ_RED, onHiz, nullptr);
    lv_obj_align(hiz, LV_ALIGN_TOP_RIGHT, -4, 3);
    if (modesButton) {
        lv_obj_t* m = button(scr, "Modes", modesW, bh, BUTTON, onModes, nullptr);
        lv_obj_align(m, LV_ALIGN_TOP_RIGHT, -(hizW + 10), 3);
    }
    const lv_coord_t buttons = hizW + 10 + (modesButton ? modesW + 6 : 0);

    lv_obj_t* s = label(scr, linkText().c_str(), &lv_font_montserrat_14,
                        st->linked() ? MUTED : 0xFF8A80);
    lv_obj_t* t = label(scr, title.c_str(), &lv_font_montserrat_20, TEXT);
    lv_label_set_long_mode(t, LV_LABEL_LONG_DOT);
    if (tall) {
        lv_obj_set_width(s, W - MARGIN - buttons);
        lv_label_set_long_mode(s, LV_LABEL_LONG_DOT);
        lv_obj_set_pos(s, MARGIN, 13);
        lv_obj_set_width(t, W - 2 * MARGIN);
        lv_obj_set_pos(t, MARGIN, 46);
    } else {
        lv_obj_set_width(t, W - MARGIN - buttons);
        lv_obj_set_pos(t, MARGIN, 3);
        lv_obj_set_pos(s, MARGIN, 26);
    }
}

// Ten wire bands: two columns of five in landscape, one column in portrait.
// `livePower`: the board page, where GND is always lit and VOUT when the
// mode's wiring uses it; the wiring page lights only the guide's own rows.
void bandGrid(lv_obj_t* scr, const std::vector<core::PinRow>& rows, size_t first, lv_coord_t room,
              bool livePower) {
    const int cols = portrait() ? 1 : 2;
    const int perCol = core::ROWS_PER_PAGE / cols;
    const lv_coord_t bw = (W - 2 * MARGIN - (cols - 1) * 8) / cols;
    const lv_coord_t pitch = room / perCol, bh = pitch - (portrait() ? 2 : 5);
    const lv_font_t* font = portrait() ? &lv_font_montserrat_14 : &lv_font_montserrat_16;
    for (size_t i = 0; i < core::ROWS_PER_PAGE && first + i < rows.size(); ++i) {
        const auto& r = rows[first + i];
        std::string io = r.wire ? r.wire->io : !r.io.empty() ? r.io : "GPIO " + std::to_string(r.gpio);
        const bool gnd = r.wire && std::string(r.wire->io) == "GND";
        const bool vout = r.wire && std::string(r.wire->io) == "VOUT";
        bool used = !r.signal.empty() || (livePower && (gnd || (vout && st->voutUsed())));
        lv_obj_t* band = wireBand(scr, r.wire, io.c_str(), r.signal.c_str(), used, bw, bh, font, false);
        lv_obj_set_pos(band, MARGIN + (i / perCol) * (bw + 8), BAR + 4 + (i % perCol) * pitch);
    }
}

void drawPick(lv_obj_t* scr) {
    topBar(scr, "Pick a mode", false);
    // Board first, then every guide; the list scrolls up and down.
    lv_obj_t* list = lv_obj_create(scr);
    lv_obj_remove_style_all(list);
    lv_obj_set_size(list, W - 2 * MARGIN, H - BAR - 6);
    lv_obj_set_pos(list, MARGIN, BAR + 4);
    lv_obj_set_flex_flow(list, LV_FLEX_FLOW_ROW_WRAP);
    lv_obj_set_style_pad_row(list, 6, 0);
    lv_obj_set_style_pad_column(list, 6, 0);
    lv_obj_set_scroll_dir(list, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(list, LV_SCROLLBAR_MODE_ACTIVE);
    const int cols = portrait() ? 2 : 3;
    const lv_coord_t bw = (W - 2 * MARGIN - (cols - 1) * 6) / cols, bh = 50;
    const bool stale = !st->boardMode().empty() && !st->linked();
    button(list, st->boardLabel().c_str(), bw, bh, stale ? BUTTON : 0x1B5E20, onBoard, nullptr);
    for (const auto& g : wiring::GUIDES)
        button(list, g.title, bw, bh, BUTTON, onPick, const_cast<char*>(g.mode));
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
    lv_obj_set_width(w, W - 2 * MARGIN);
    lv_label_set_long_mode(w, LV_LABEL_LONG_WRAP);
    lv_obj_set_pos(w, MARGIN, BAR + 72);

    lv_obj_t* note = label(scr, step.note, &lv_font_montserrat_16, MUTED);
    lv_obj_set_width(note, W - 2 * MARGIN);
    lv_label_set_long_mode(note, LV_LABEL_LONG_WRAP);
    lv_obj_align_to(note, w, LV_ALIGN_OUT_BOTTOM_LEFT, 0, 6);

    const lv_coord_t navW = (W - 2 * MARGIN - 8) / 2 < 140 ? (W - 2 * MARGIN - 8) / 2 : 140;
    lv_obj_t* back = button(scr, LV_SYMBOL_LEFT " back", navW, 44, BUTTON, onBack, nullptr);
    lv_obj_align(back, LV_ALIGN_BOTTOM_LEFT, MARGIN, -6);
    bool last = st->guideStep() + 1 >= g->count;
    lv_obj_t* next = button(scr, last ? "done " LV_SYMBOL_OK : "next " LV_SYMBOL_RIGHT, navW, 44,
                            0x1565C0, onNext, nullptr);
    lv_obj_align(next, LV_ALIGN_BOTTOM_RIGHT, -MARGIN, -6);
}

void drawOverview(lv_obj_t* scr) {
    std::string title = st->boardMode().empty() ? "Board: no mode yet" : st->boardLabel();
    if (st->overviewPages() > 1)
        title += " (" + std::to_string(st->overviewPage() + 1) + "/" + std::to_string(st->overviewPages()) + ")";
    topBar(scr, title, true);

    const std::string note = st->overviewNote();
    const lv_coord_t room = H - BAR - 6 - (note.empty() ? 0 : 20);
    bandGrid(scr, st->overviewRows(), st->overviewPage() * core::ROWS_PER_PAGE, room, true);
    if (!note.empty()) {
        lv_obj_t* l = label(scr, note.c_str(), &lv_font_montserrat_14, MUTED);
        lv_obj_set_width(l, W - 2 * MARGIN);
        lv_label_set_long_mode(l, LV_LABEL_LONG_DOT);
        lv_obj_set_pos(l, MARGIN, BAR + 6 + room);
    }
}

// End of a guide: that guide's pins on the loom, and how the board compares.
void drawWired(lv_obj_t* scr) {
    topBar(scr, std::string(st->guide()->title) + " wiring", true);
    // The status line below the bands: one line, or two when it is long
    // ("Board: HIZ - set Sub-GHz (CC1101) on the Bit Pirate").
    std::string status = st->boardStatus();
    // Wrapped at the label's width: one line, or two or three in portrait.
    lv_point_t size;
    lv_txt_get_size(&size, status.c_str(), &lv_font_montserrat_16, 0, 0, W - 2 * MARGIN, LV_TEXT_FLAG_NONE);
    const lv_coord_t room = H - BAR - size.y - 12;
    bandGrid(scr, st->wiredRows(), 0, room, false);
    bool ok = status.find(" - matches") != std::string::npos;
    lv_obj_t* l = label(scr, status.c_str(), &lv_font_montserrat_16, ok ? 0x43A047 : 0xFDD835);
    lv_obj_set_width(l, W - 2 * MARGIN);
    lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP);
    lv_obj_set_pos(l, MARGIN, BAR + 6 + room);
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
    // The mode list only shows the Board button: redrawing it for every pin
    // change would throw away the list's scroll position.
    if (st->screen() == core::Screen::Pick)
        return "P|" + st->boardLabel() + (st->linked() ? "|L" : "|-") + linkText();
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

void relayout() { dirty = true; }

void refresh() {
    std::string sig = signature();
    if (!dirty && sig == shown) return;
    dirty = false;
    shown = sig;
    W = lv_disp_get_hor_res(nullptr);
    H = lv_disp_get_ver_res(nullptr);
    BAR = portrait() ? 74 : 46;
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
