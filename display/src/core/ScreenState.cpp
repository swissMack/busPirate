#include "core/ScreenState.h"

#include <cstring>

namespace core {

void ScreenState::onMsg(const LinkMsg& msg, uint32_t nowMs) {
    isLinked = true;
    lastMsgMs = nowMs;
    switch (msg.kind) {
        case LinkMsg::Mode: {
            const std::string& newMode = msg.fields[0];
            std::vector<std::string> mappings(msg.fields.begin() + 1, msg.fields.end());
            bool changed = newMode != mode;
            mode = newMode;
            livePins = mapPins(mode, mappings);
            if (page >= overviewPages()) page = 0;
            if (current == Screen::HizPending && mode == "HIZ") {
                current = Screen::HizDone;
            } else if (changed && mode != "HIZ" && current != Screen::HizPending) {
                current = Screen::Overview;
                page = 0;
            }
            break;
        }
        case LinkMsg::Conn:
            conn = msg.fields;
            break;
        case LinkMsg::Adapter:
            adapterInfo = msg.fields;
            if (current != Screen::HizPending) current = Screen::Adapter;
            break;
        case LinkMsg::Heartbeat:
            break;
    }
}

void ScreenState::tick(uint32_t nowMs) {
    if (isLinked && nowMs - lastMsgMs >= LINK_TIMEOUT_MS) isLinked = false;
}

void ScreenState::showPick() {
    current = Screen::Pick;
    activeGuide = nullptr;
}

void ScreenState::showOverview() {
    current = Screen::Overview;
    page = 0;
}

void ScreenState::pickMode(const char* wanted) {
    for (const auto& g : wiring::GUIDES) {
        if (std::strcmp(g.mode, wanted) == 0) {
            activeGuide = &g;
            stepIndex = 0;
            current = Screen::Guide;
            return;
        }
    }
}

void ScreenState::next() {
    switch (current) {
        case Screen::Guide:
            if (stepIndex + 1 < activeGuide->count) ++stepIndex;
            else current = Screen::Wired;
            break;
        case Screen::Overview:
            if (page + 1 < overviewPages()) ++page;
            break;
        case Screen::HizDone:
        case Screen::Adapter:
            showPick();
            break;
        default:
            break;
    }
}

void ScreenState::back() {
    switch (current) {
        case Screen::Guide:
            if (stepIndex > 0) --stepIndex;
            else showPick();
            break;
        case Screen::Overview:
            if (page > 0) --page;
            break;
        case Screen::Wired:
            current = Screen::Guide;  // back to the last step
            break;
        case Screen::HizPending:  // no answer yet (or no Bit Pirate): let the owner leave
        case Screen::HizDone:
        case Screen::Adapter:
            showPick();
            break;
        default:
            break;
    }
}

bool ScreenState::tapHiz() {
    current = Screen::HizPending;
    return true;
}

std::vector<PinRow> ScreenState::overviewRows() const {
    // With pins off the loom, the unused (greyed) IO wires are left out so
    // those pins fit on the first page (owner, 2026-12-17); GND and VOUT stay.
    bool offLoom = false;
    for (const auto& p : livePins) offLoom = offLoom || p.wire == nullptr;
    std::vector<PinRow> rows;
    for (const auto& w : wiring::LOOM) {
        std::string signals;
        for (const auto& p : livePins) {
            if (p.wire == &w) {
                if (!signals.empty()) signals += " ";
                signals += p.signal;
            }
        }
        if (offLoom && signals.empty() && w.gpio >= 0) continue;
        rows.push_back({signals, w.gpio, &w});
    }
    for (const auto& p : livePins)
        if (p.wire == nullptr) rows.push_back(p);
    return rows;
}

std::vector<PinRow> ScreenState::wiredRows() const {
    std::vector<PinRow> rows;
    for (const auto& w : wiring::LOOM) {
        std::string signal;
        for (uint8_t i = 0; activeGuide && i < activeGuide->count; ++i)
            if (std::string(activeGuide->steps[i].io) == w.io) signal = activeGuide->steps[i].target;
        rows.push_back({signal, w.gpio, &w});
    }
    // A wire from the DevKit itself (the LED strip's 5V) takes the VOUT
    // slot when the guide leaves VOUT unused. "ANY" (DIO) is not a pin.
    for (uint8_t i = 0; activeGuide && i < activeGuide->count; ++i) {
        const auto& step = activeGuide->steps[i];
        const std::string io = step.io;
        if (io == "ANY") continue;
        bool onLoom = false;
        for (const auto& w : wiring::LOOM) onLoom = onLoom || io == w.io;
        if (onLoom || !rows.back().signal.empty()) continue;
        rows.back() = {step.target, rows.back().gpio, nullptr, io};  // "DevKit 5V"
    }
    return rows;
}

std::string ScreenState::boardStatus() const {
    if (!isLinked) return "Board: no Bit Pirate";
    if (mode.empty()) return "Board: no mode yet";
    if (activeGuide && mode == activeGuide->mode) return "Board: " + mode + " - matches";
    std::string want = activeGuide ? activeGuide->title : "";
    return "Board: " + mode + " - set " + want + " on the Bit Pirate";
}

bool ScreenState::voutUsed() const {
    for (const auto& g : wiring::GUIDES) {
        if (mode != g.mode) continue;
        for (uint8_t i = 0; i < g.count; ++i)
            if (std::string(g.steps[i].io) == "VOUT") return true;
        return false;
    }
    return true;
}

std::string ScreenState::overviewNote() const {
    for (const auto& p : livePins)
        if (p.wire == nullptr) return "Grey GPIO: not on the loom - use the DevKit pin";
    return "";
}

std::string ScreenState::boardLabel() const {
    if (mode.empty()) return "Board";
    return "Board: " + mode + (isLinked ? "" : " (last seen)");
}

size_t ScreenState::overviewPages() const {
    size_t n = overviewRows().size();
    return n == 0 ? 1 : (n + ROWS_PER_PAGE - 1) / ROWS_PER_PAGE;
}

}  // namespace core
