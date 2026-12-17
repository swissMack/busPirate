#include "ui/Theme.h"

#include <string.h>

namespace ui {

const wiring::LoomWire* loomByIo(const char* io) {
    for (const auto& w : wiring::LOOM)
        if (strcmp(w.io, io) == 0) return &w;
    return nullptr;
}

lv_obj_t* label(lv_obj_t* parent, const char* text, const lv_font_t* font, uint32_t colour) {
    lv_obj_t* l = lv_label_create(parent);
    lv_label_set_text(l, text);
    lv_obj_set_style_text_font(l, font, 0);
    lv_obj_set_style_text_color(l, lv_color_hex(colour), 0);
    return l;
}

lv_obj_t* wireBand(lv_obj_t* parent, const wiring::LoomWire* wire, const char* io,
                   const char* signal, bool used, lv_coord_t w, lv_coord_t h,
                   const lv_font_t* font) {
    lv_obj_t* band = lv_obj_create(parent);
    lv_obj_set_size(band, w, h);
    lv_obj_clear_flag(band, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_clear_flag(band, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_style_radius(band, 4, 0);
    lv_obj_set_style_pad_all(band, 2, 0);
    lv_obj_set_style_pad_left(band, 8, 0);
    lv_obj_set_style_pad_right(band, 8, 0);

    const uint32_t fill = wire ? wire->colour.rgb : OFF_LOOM;
    const uint32_t text = wire ? wire->colour.text : TEXT;
    lv_obj_set_style_bg_color(band, lv_color_hex(fill), 0);
    lv_obj_set_style_bg_opa(band, LV_OPA_COVER, 0);
    if (wire && wire->colour.outline != 0) {
        lv_obj_set_style_border_color(band, lv_color_hex(wire->colour.outline), 0);
        lv_obj_set_style_border_width(band, 2, 0);
    } else {
        lv_obj_set_style_border_width(band, 0, 0);
    }
    if (!used) lv_obj_set_style_opa(band, LV_OPA_30, 0);

    lv_obj_t* left = label(band, "", font, text);
    if (used && signal && *signal) lv_label_set_text_fmt(left, "%s  %s", io, signal);
    else lv_label_set_text(left, io);
    lv_obj_align(left, LV_ALIGN_LEFT_MID, 0, 0);

    if (wire) {
        lv_obj_t* right = label(band, wire->colour.name, &lv_font_montserrat_14, text);
        lv_obj_align(right, LV_ALIGN_RIGHT_MID, 0, 0);
    }
    return band;
}

lv_obj_t* button(lv_obj_t* parent, const char* text, lv_coord_t w, lv_coord_t h,
                 uint32_t colour, lv_event_cb_t onClick, void* userData) {
    lv_obj_t* b = lv_btn_create(parent);
    lv_obj_set_size(b, w, h);
    lv_obj_set_style_bg_color(b, lv_color_hex(colour), 0);
    lv_obj_set_style_radius(b, 6, 0);
    lv_obj_add_event_cb(b, onClick, LV_EVENT_CLICKED, userData);
    lv_obj_t* l = label(b, text, &lv_font_montserrat_20, TEXT);
    lv_obj_center(l);
    return b;
}

}  // namespace ui
