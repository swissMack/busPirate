#pragma once

// What the touch screen shows, driven by link messages, taps and time.
// Rules (spec + plan rulings):
// - Starts on Pick. Picking a mode walks its guide (GND first); after the
//   last step comes Wired: that guide's pins on the loom, plus a line
//   comparing it with the board's live mode (owner, 2026-12-17).
// - The Overview shows the board's live pins on all 10 loom wires, plus any
//   pin off the loom, 10 rows a page.
// - When the board's mode changes, the board wins: the screen goes to the
//   Overview. The same mode re-sent (every 5 s) changes nothing.
// - HiZ works from every screen: HizPending until the board reports HIZ,
//   then HizDone; back/next from there returns to Pick.
// - No line for 12 s: linked() is false (a banner); every screen stays usable.

#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "core/LinkParser.h"
#include "core/LoomMap.h"

namespace core {

enum class Screen { Pick, Guide, Overview, HizPending, HizDone, Adapter, Wired };

constexpr uint32_t LINK_TIMEOUT_MS = 12000;
constexpr size_t ROWS_PER_PAGE = 10;

class ScreenState {
public:
    void onMsg(const LinkMsg& msg, uint32_t nowMs);
    void tick(uint32_t nowMs);

    void showPick();
    void showOverview();  // the board's live pins, page 1
    // Start the guide for a firmware mode name ("I2C", "1WIRE"…); ignored
    // when the mode has no guide.
    void pickMode(const char* mode);
    void next();  // guide: next step; overview: next page; HiZ done: Pick
    void back();  // guide: previous step (Pick from the first); overview: previous page
    bool tapHiz();  // true: send "BP1|HIZ"

    Screen screen() const { return current; }
    bool linked() const { return isLinked; }

    const wiring::Guide* guide() const { return activeGuide; }
    size_t guideStep() const { return stepIndex; }
    const wiring::Step& step() const { return activeGuide->steps[stepIndex]; }

    const std::string& boardMode() const { return mode; }
    const std::vector<PinRow>& pins() const { return livePins; }
    std::vector<PinRow> overviewRows() const;
    // Wired: the 10 loom wires, each with the guide's target for it ("" if unused).
    std::vector<PinRow> wiredRows() const;
    // Wired: "Board: no Bit Pirate", "Board: I2C - matches",
    // "Board: HIZ - set I2C on the Bit Pirate"…
    std::string boardStatus() const;
    // Pick's button and the board page's title: "Board", "Board: I2C", or
    // "Board: I2C (last seen)" while the link is down.
    std::string boardLabel() const;
    // Board page: is VOUT part of this mode's wiring? Not when its guide
    // has no VOUT step (LED takes 5V, UART none); modes without a guide keep it.
    bool voutUsed() const;
    // Board page footnote when a pin is off the loom, else "".
    std::string overviewNote() const;
    size_t overviewPage() const { return page; }
    size_t overviewPages() const;

    const std::vector<std::string>& connection() const { return conn; }
    const std::vector<std::string>& adapter() const { return adapterInfo; }

private:
    Screen current = Screen::Pick;
    bool isLinked = false;
    uint32_t lastMsgMs = 0;
    const wiring::Guide* activeGuide = nullptr;
    size_t stepIndex = 0;
    std::string mode;
    std::vector<PinRow> livePins;
    size_t page = 0;
    std::vector<std::string> conn;
    std::vector<std::string> adapterInfo;
};

}  // namespace core
