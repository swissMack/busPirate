#include <string>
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
                   const lv_font_t* font, bool colourName) {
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

    std::string leftText = io;
    if (used && signal && *signal) leftText += std::string("  ") + signal;
    const lv_coord_t inner = w - 16;  // pad_left + pad_right
    lv_point_t ls, rs{0, 0};
    lv_txt_get_size(&ls, leftText.c_str(), font, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    if (wire)
        lv_txt_get_size(&rs, wire->colour.name, &lv_font_montserrat_14, 0, 0, LV_COORD_MAX,
                        LV_TEXT_FLAG_NONE);
    // The colour name only when both fit: the fill already shows the colour,
    // and the guide page names it in full.
    const bool showColour = colourName && wire && ls.x + 6 + rs.x <= inner;

    lv_obj_t* left = label(band, leftText.c_str(), font, text);
    lv_obj_set_width(left, showColour ? inner - rs.x - 6 : inner);
    lv_label_set_long_mode(left, LV_LABEL_LONG_DOT);
    lv_obj_align(left, LV_ALIGN_LEFT_MID, 0, 0);

    if (showColour) {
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
    // Font 20, or 16 on two centred lines when the text is wider than the button.
    lv_point_t size;
    lv_txt_get_size(&size, text, &lv_font_montserrat_20, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    const bool wide = size.x > w - 12;
    lv_obj_t* l = label(b, text, wide ? &lv_font_montserrat_16 : &lv_font_montserrat_20, TEXT);
    if (wide) {
        lv_obj_set_width(l, w - 12);
        lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP);
        lv_obj_set_style_text_align(l, LV_TEXT_ALIGN_CENTER, 0);
    }
    lv_obj_center(l);
    return b;
}

}  // namespace ui
