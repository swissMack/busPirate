// Native tests for the touch display's pure logic: pio test -e native
#include <unity.h>

#include <string>
#include <vector>

#include "core/LinkParser.h"
#include "core/LoomMap.h"
#include "core/ScreenState.h"
#include "core/Orientation.h"

using core::LinkMsg;
using core::LinkParser;
using core::Screen;
using core::ScreenState;

void setUp() {}
void tearDown() {}

static std::vector<LinkMsg> feedAll(LinkParser& p, const std::string& bytes) {
    std::vector<LinkMsg> out;
    for (char c : bytes)
        if (auto m = p.feed(c)) out.push_back(*m);
    return out;
}

static LinkMsg msg(const std::string& line) {
    LinkParser p;
    auto all = feedAll(p, line + "\n");
    TEST_ASSERT_EQUAL(1, all.size());
    return all[0];
}

// -- LinkParser ---------------------------------------------------------------

void test_parser_mode_line() {
    LinkMsg m = msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12");
    TEST_ASSERT_TRUE(m.kind == LinkMsg::Mode);
    TEST_ASSERT_EQUAL(3, m.fields.size());
    TEST_ASSERT_EQUAL_STRING("I2C", m.fields[0].c_str());
    TEST_ASSERT_EQUAL_STRING("SDA GPIO 13", m.fields[1].c_str());
    TEST_ASSERT_EQUAL_STRING("SCL GPIO 12", m.fields[2].c_str());
}

void test_parser_crlf_and_conn() {
    LinkParser p;
    auto all = feedAll(p, "BP1|CONN|WIFI|192.168.1.50\r\n");
    TEST_ASSERT_EQUAL(1, all.size());
    TEST_ASSERT_TRUE(all[0].kind == LinkMsg::Conn);
    TEST_ASSERT_EQUAL_STRING("192.168.1.50", all[0].fields[1].c_str());
}

void test_parser_ignores_noise() {
    LinkParser p;
    auto all = feedAll(p, std::string("\x00\xffgarbage\nBP1|HB\nBP1|NOPE|x\n", 26));
    TEST_ASSERT_EQUAL(1, all.size());
    TEST_ASSERT_TRUE(all[0].kind == LinkMsg::Heartbeat);
}

void test_parser_drops_overlong() {
    LinkParser p;
    auto all = feedAll(p, "BP1|MODE|I2C|" + std::string(250, 'x') + "\nBP1|HB\n");
    TEST_ASSERT_EQUAL(1, all.size());
    TEST_ASSERT_TRUE(all[0].kind == LinkMsg::Heartbeat);
}

void test_parser_restarts_at_a_new_prefix() {
    LinkParser p;  // a line cut by an unplug runs into the next one
    auto all = feedAll(p, "BP1|MODE|I2C|SDA GPBP1|HB\ngarbageBP1|HB\n");
    TEST_ASSERT_EQUAL(2, all.size());
    TEST_ASSERT_TRUE(all[0].kind == LinkMsg::Heartbeat);
    TEST_ASSERT_TRUE(all[1].kind == LinkMsg::Heartbeat);
}

// -- LoomMap ------------------------------------------------------------------

void test_loom_maps_gpio13_to_io0_orange() {
    auto rows = core::mapPins("I2C", {"SDA GPIO 13", "SCL GPIO 12"});
    TEST_ASSERT_EQUAL(2, rows.size());
    TEST_ASSERT_NOT_NULL(rows[0].wire);
    TEST_ASSERT_EQUAL_STRING("IO0", rows[0].wire->io);
    TEST_ASSERT_EQUAL_STRING("orange", rows[0].wire->colour.name);
    TEST_ASSERT_EQUAL_STRING("SDA", rows[0].signal.c_str());
}

void test_loom_unknown_gpio() {
    auto rows = core::mapPins("JTAG", {"SCAN GPIO 6"});
    TEST_ASSERT_EQUAL(1, rows.size());
    TEST_ASSERT_NULL(rows[0].wire);
    TEST_ASSERT_EQUAL(6, rows[0].gpio);
}

void test_led_hides_clock() {
    auto rows = core::mapPins("LED", {"DATA GPIO 15", "CLOCK GPIO 16"});
    TEST_ASSERT_EQUAL(1, rows.size());
    TEST_ASSERT_EQUAL_STRING("IO7", rows[0].wire->io);
}

void test_lines_without_a_gpio_are_skipped() {
    auto rows = core::mapPins("UART", {"TX GPIO 18", "BAUD 115200"});
    TEST_ASSERT_EQUAL(1, rows.size());
}

// -- ScreenState --------------------------------------------------------------

void test_starts_on_pick() {
    ScreenState s;
    TEST_ASSERT_TRUE(s.screen() == Screen::Pick);
}

void test_guide_steps_from_tables() {
    ScreenState s;
    s.pickMode("I2C");
    TEST_ASSERT_TRUE(s.screen() == Screen::Guide);
    TEST_ASSERT_EQUAL_STRING("GND", s.step().io);
    size_t count = s.guide()->count;
    for (size_t i = 1; i < count; ++i) {
        s.next();
        TEST_ASSERT_EQUAL(i, s.guideStep());
    }
    s.next();
    TEST_ASSERT_TRUE(s.screen() == Screen::Wired);  // the guide's own wiring, not the board's
    s.back();
    TEST_ASSERT_TRUE(s.screen() == Screen::Guide);
    TEST_ASSERT_EQUAL(count - 1, s.guideStep());
}

static void finishGuide(ScreenState& s, const char* mode) {
    s.pickMode(mode);
    for (size_t i = 0; i < s.guide()->count; ++i) s.next();
}

void test_wired_rows_light_the_guide_pins() {
    ScreenState s;  // no Bit Pirate at all
    finishGuide(s, "I2C");
    auto rows = s.wiredRows();
    TEST_ASSERT_EQUAL(10, rows.size());
    TEST_ASSERT_EQUAL_STRING("IO0", rows[0].wire->io);
    TEST_ASSERT_EQUAL_STRING("SDA", rows[0].signal.c_str());
    TEST_ASSERT_EQUAL_STRING("SCL", rows[1].signal.c_str());
    TEST_ASSERT_EQUAL_STRING("", rows[2].signal.c_str());  // IO2 unused
    TEST_ASSERT_EQUAL_STRING("GND", rows[8].signal.c_str());
    TEST_ASSERT_EQUAL_STRING("VCC", rows[9].signal.c_str());
}

void test_wired_board_status() {
    ScreenState s;
    finishGuide(s, "I2C");
    TEST_ASSERT_EQUAL_STRING("Board: no Bit Pirate", s.boardStatus().c_str());
    s.onMsg(msg("BP1|MODE|HIZ"), 0);  // no change of screen: HIZ is not a mode change
    TEST_ASSERT_TRUE(s.screen() == Screen::Wired);
    TEST_ASSERT_EQUAL_STRING("Board: HIZ - set I2C on the Bit Pirate", s.boardStatus().c_str());
    ScreenState t;
    t.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    finishGuide(t, "I2C");
    TEST_ASSERT_EQUAL_STRING("Board: I2C - matches", t.boardStatus().c_str());
    finishGuide(t, "1WIRE");
    TEST_ASSERT_EQUAL_STRING("Board: I2C - set 1-Wire on the Bit Pirate", t.boardStatus().c_str());
}

void test_back_from_first_step_returns_to_pick() {
    ScreenState s;
    s.pickMode("SPI");
    s.back();
    TEST_ASSERT_TRUE(s.screen() == Screen::Pick);
}

void test_board_wins_over_guide() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|HIZ"), 0);
    s.pickMode("SPI");
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 100);
    TEST_ASSERT_TRUE(s.screen() == Screen::Overview);
    TEST_ASSERT_EQUAL_STRING("I2C", s.boardMode().c_str());
}

void test_same_mode_resent_keeps_the_guide() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    s.pickMode("SPI");
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 5000);
    TEST_ASSERT_TRUE(s.screen() == Screen::Guide);
}

void test_hiz_from_every_screen() {
    for (int start = 0; start < 4; ++start) {
        ScreenState s;
        s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);  // Overview
        if (start == 1) s.showPick();
        if (start == 2) s.pickMode("UART");
        if (start == 3) s.onMsg(msg("BP1|ADAPTER|Flash|SPI flash"), 10);
        TEST_ASSERT_TRUE(s.tapHiz());
        TEST_ASSERT_TRUE(s.screen() == Screen::HizPending);
        s.onMsg(msg("BP1|MODE|HIZ"), 20);
        TEST_ASSERT_TRUE(s.screen() == Screen::HizDone);
        s.back();
        TEST_ASSERT_TRUE(s.screen() == Screen::Pick);
    }
}

void test_hiz_pending_can_be_left() {
    ScreenState s;  // no Bit Pirate answering: Back must still leave the screen
    TEST_ASSERT_TRUE(s.tapHiz());
    s.back();
    TEST_ASSERT_TRUE(s.screen() == Screen::Pick);
    s.onMsg(msg("BP1|MODE|HIZ"), 20);  // a late HIZ does not pull the owner away
    TEST_ASSERT_TRUE(s.screen() == Screen::Pick);
    TEST_ASSERT_TRUE(s.tapHiz());
    s.next();  // swipe left is ignored while waiting
    TEST_ASSERT_TRUE(s.screen() == Screen::HizPending);
}

void test_link_lost_after_12s() {
    ScreenState s;
    s.onMsg(msg("BP1|HB"), 1000);
    TEST_ASSERT_TRUE(s.linked());
    s.pickMode("I2C");
    s.tick(12999);
    TEST_ASSERT_TRUE(s.linked());
    s.tick(13000);
    TEST_ASSERT_FALSE(s.linked());
    TEST_ASSERT_TRUE(s.screen() == Screen::Guide);  // guides stay usable
    s.onMsg(msg("BP1|HB"), 14000);
    TEST_ASSERT_TRUE(s.linked());
}

void test_overview_lists_all_ten_loom_wires() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    auto rows = s.overviewRows();
    TEST_ASSERT_EQUAL(10, rows.size());
    TEST_ASSERT_EQUAL(1, s.overviewPages());
    TEST_ASSERT_EQUAL_STRING("SDA", rows[0].signal.c_str());  // IO0
    TEST_ASSERT_EQUAL_STRING("", rows[2].signal.c_str());     // IO2 unused
}

void test_overview_pages_long_lists() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|JTAG|SCAN GPIO 13|SCAN GPIO 12|SCAN GPIO 11|SCAN GPIO 10|"
                "SCAN GPIO 18|SCAN GPIO 17|SCAN GPIO 16|SCAN GPIO 15|SCAN GPIO 6|SCAN GPIO 7"), 0);
    auto rows = s.overviewRows();
    TEST_ASSERT_EQUAL(12, rows.size());  // 10 loom wires + GPIO 6 and 7
    TEST_ASSERT_EQUAL(2, s.overviewPages());
    s.next();
    TEST_ASSERT_EQUAL(1, s.overviewPage());
    s.back();
    TEST_ASSERT_EQUAL(0, s.overviewPage());
}

void test_overview_drops_unused_loom_wires_when_pins_are_off_it() {
    ScreenState s;  // the firmware's default JTAG line: no loom pin at all
    s.onMsg(msg("BP1|MODE|JTAG|SCAN GPIO 1|SCAN GPIO 3|SCAN GPIO 5|SCAN GPIO 7 ..."), 0);
    auto rows = s.overviewRows();
    TEST_ASSERT_EQUAL(6, rows.size());  // GND, VOUT, then the four scan pins
    TEST_ASSERT_EQUAL_STRING("GND", rows[0].wire->io);
    TEST_ASSERT_EQUAL_STRING("VOUT", rows[1].wire->io);
    TEST_ASSERT_NULL(rows[2].wire);
    TEST_ASSERT_EQUAL(1, rows[2].gpio);
    TEST_ASSERT_EQUAL(7, rows[5].gpio);
    TEST_ASSERT_EQUAL(1, s.overviewPages());
    // only the firmware's " ..." may follow the number
    TEST_ASSERT_EQUAL(0, core::mapPins("JTAG", {"SCAN GPIO 7 x", "SCAN GPIO 7..."}).size());

    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 6"), 10);  // one on, one off the loom
    rows = s.overviewRows();
    TEST_ASSERT_EQUAL(4, rows.size());  // IO0 SDA, GND, VOUT, GPIO 6 SCL
    TEST_ASSERT_EQUAL_STRING("SDA", rows[0].signal.c_str());
    TEST_ASSERT_EQUAL_STRING("SCL", rows[3].signal.c_str());

    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 20);  // all on the loom: all 10 wires
    TEST_ASSERT_EQUAL(10, s.overviewRows().size());
}

void test_board_label_says_last_seen_when_unlinked() {
    ScreenState s;
    TEST_ASSERT_EQUAL_STRING("Board", s.boardLabel().c_str());
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 1000);
    TEST_ASSERT_EQUAL_STRING("Board: I2C", s.boardLabel().c_str());
    s.tick(1000 + core::LINK_TIMEOUT_MS);
    TEST_ASSERT_FALSE(s.linked());
    TEST_ASSERT_EQUAL_STRING("Board: I2C (last seen)", s.boardLabel().c_str());
    s.onMsg(msg("BP1|HB"), 20000);
    TEST_ASSERT_EQUAL_STRING("Board: I2C", s.boardLabel().c_str());
}

void test_board_page_vout_follows_the_guide() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    TEST_ASSERT_TRUE(s.voutUsed());
    s.onMsg(msg("BP1|MODE|LED|DATA GPIO 15|CLOCK GPIO 16"), 0);
    TEST_ASSERT_FALSE(s.voutUsed());  // the strip takes 5V, never VOUT
    s.onMsg(msg("BP1|MODE|UART|TX GPIO 18|RX GPIO 17"), 0);
    TEST_ASSERT_FALSE(s.voutUsed());  // the app's UART wiring has no supply wire
    s.onMsg(msg("BP1|MODE|JTAG|SCAN GPIO 4|SCAN GPIO 5"), 0);
    TEST_ASSERT_FALSE(s.voutUsed());  // JTAG: the target powers itself
    s.onMsg(msg("BP1|MODE|WIFI|SSID home"), 0);
    TEST_ASSERT_TRUE(s.voutUsed());   // no guide: keep it lit
}

void test_board_page_notes_pins_off_the_loom() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    TEST_ASSERT_EQUAL_STRING("", s.overviewNote().c_str());
    s.onMsg(msg("BP1|MODE|JTAG|SCAN GPIO 4|SCAN GPIO 5"), 0);
    TEST_ASSERT_EQUAL_STRING("Grey GPIO: not on the loom - use the DevKit pin", s.overviewNote().c_str());
}

void test_every_bit_pirate_mode_with_wires_has_a_guide() {
    const char* modes[] = {"HDUART", "2WIRE", "3WIRE", "INFRARED", "JTAG", "I2S", "CAN", "ETHERNET",
                           "SUBGHZ", "RFID", "RF24", "FM", "CELL", "LORA", "DIO"};
    for (const char* m : modes) {
        ScreenState s;
        s.pickMode(m);
        TEST_ASSERT_TRUE_MESSAGE(s.screen() == core::Screen::Guide, m);
        TEST_ASSERT_EQUAL_STRING_MESSAGE("GND", s.step().io, m);
    }
}

void test_jtag_wiring_page_lights_all_eight_wires() {
    ScreenState s;
    s.pickMode("JTAG");
    for (int i = 0; i < 9; ++i) s.next();  // GND + 8 SCAN steps
    TEST_ASSERT_TRUE(s.screen() == core::Screen::Wired);
    int lit = 0;
    for (const auto& r : s.wiredRows()) if (r.signal == "SCAN") ++lit;
    TEST_ASSERT_EQUAL(8, lit);
}

void test_led_wiring_page_shows_the_devkit_5v_pin() {
    // The strip's 5V comes from the DevKit's 5V pin, not the loom: it takes
    // the unused VOUT slot, lit, so all three wires show.
    ScreenState s;
    finishGuide(s, "LED");
    auto rows = s.wiredRows();
    TEST_ASSERT_EQUAL(10, rows.size());
    TEST_ASSERT_EQUAL_STRING("DATA / DIN", rows[7].signal.c_str());  // IO7
    TEST_ASSERT_EQUAL_STRING("GND", rows[8].signal.c_str());
    TEST_ASSERT_NULL(rows[9].wire);
    TEST_ASSERT_EQUAL_STRING("DevKit 5V", rows[9].io.c_str());
    TEST_ASSERT_EQUAL_STRING("5V", rows[9].signal.c_str());
}

void test_can_wiring_page_and_board_status() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|CAN|CS GPIO 17|SCK GPIO 16|SI GPIO 15|SO GPIO 18"), 0);
    s.pickMode("CAN");
    for (int i = 0; i < 6; ++i) s.next();
    TEST_ASSERT_TRUE(s.screen() == core::Screen::Wired);
    TEST_ASSERT_EQUAL_STRING("Board: CAN - matches", s.boardStatus().c_str());
}

void test_dio_board_page_shows_the_pins_dio_touched() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|DIO"), 0);
    TEST_ASSERT_TRUE(s.screen() == core::Screen::Overview);
    s.onMsg(msg("BP1|MODE|DIO|OUT GPIO 12|PWM GPIO 13"), 10);
    TEST_ASSERT_TRUE(s.screen() == core::Screen::Overview);  // same mode: stays put
    std::string io0, io1;
    for (const auto& r : s.overviewRows()) {
        if (r.wire && std::string(r.wire->io) == "IO0") io0 = r.signal;
        if (r.wire && std::string(r.wire->io) == "IO1") io1 = r.signal;
    }
    TEST_ASSERT_EQUAL_STRING("PWM", io0.c_str());  // GPIO 13
    TEST_ASSERT_EQUAL_STRING("OUT", io1.c_str());  // GPIO 12
    TEST_ASSERT_EQUAL_STRING("", s.overviewNote().c_str());
}

void test_adapter_screen_then_mode_change_goes_to_overview() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|HIZ"), 0);
    s.onMsg(msg("BP1|ADAPTER|Flash|SPI flash|25Q32"), 10);
    TEST_ASSERT_TRUE(s.screen() == Screen::Adapter);
    s.onMsg(msg("BP1|MODE|SPI|MISO GPIO 18"), 20);
    TEST_ASSERT_TRUE(s.screen() == Screen::Overview);
}

void test_show_overview_from_pick() {
    ScreenState s;
    s.onMsg(msg("BP1|MODE|I2C|SDA GPIO 13|SCL GPIO 12"), 0);
    s.showPick();
    s.showOverview();
    TEST_ASSERT_TRUE(s.screen() == Screen::Overview);
    TEST_ASSERT_EQUAL(0, s.overviewPage());
}

using core::Orientation;

void test_orientation_starts_in_portrait() {
    Orientation o;
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.current());
    // flat on the bench or leaning back at an angle: stays portrait
    for (uint32_t t = 0; t <= 5000; t += 100)
        TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(0.3f, 0.2f, 0.9f, t));
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(0.3f, 0.4f, 0.6f, 6000));
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(0.3f, 0.4f, 0.6f, 8000));
    // clearly tilted sideways for 1 s: turns to landscape
    o.update(0.9f, 0.1f, 0.2f, 9000);
    TEST_ASSERT_EQUAL(Orientation::Landscape, o.update(0.9f, 0.1f, 0.2f, 10000));
}

void test_orientation_flips_after_1s() {
    Orientation o;  // starts in portrait
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(-0.9f, 0, 0.1f, 0));
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(-0.9f, 0, 0.1f, 999));
    TEST_ASSERT_EQUAL(Orientation::LandscapeFlipped, o.update(-0.9f, 0, 0.1f, 1000));
    TEST_ASSERT_EQUAL(Orientation::LandscapeFlipped, o.current());
    o.update(0.9f, 0, 0.1f, 2000);
    TEST_ASSERT_EQUAL(Orientation::Landscape, o.update(0.9f, 0, 0.1f, 3000));
}

void test_orientation_ignores_wobble() {
    Orientation o;
    for (uint32_t t = 0; t <= 5000; t += 50) {
        float ax = ((t / 300) % 2) ? 0.9f : -0.9f;
        TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(ax, 0, 0.1f, t));
    }
}

void test_orientation_portrait_both_ways() {
    Orientation o;  // ay: gravity along the long side
    o.update(0.9f, 0.1f, 0.2f, 0);
    TEST_ASSERT_EQUAL(Orientation::Landscape, o.update(0.9f, 0.1f, 0.2f, 1000));  // tilted
    o.update(0.1f, 0.9f, 0.2f, 1100);
    TEST_ASSERT_EQUAL(Orientation::Landscape, o.update(0.1f, 0.9f, 0.2f, 2099));
    TEST_ASSERT_EQUAL(Orientation::Portrait, o.update(0.1f, 0.9f, 0.2f, 2100));
    o.update(0.1f, -0.9f, 0.2f, 3000);
    TEST_ASSERT_EQUAL(Orientation::PortraitFlipped, o.update(0.1f, -0.9f, 0.2f, 4000));
    // halfway between (45 degrees): the stronger axis wins only when clear
    o.update(0.6f, -0.62f, 0.2f, 5000);
    TEST_ASSERT_EQUAL(Orientation::PortraitFlipped, o.update(0.6f, -0.62f, 0.2f, 7000));
}

void test_orientation_flat_keeps_last() {
    Orientation o;
    o.update(-0.9f, 0, 0.1f, 0);
    o.update(-0.9f, 0, 0.1f, 1000);  // flipped
    for (uint32_t t = 1000; t <= 5000; t += 100)
        TEST_ASSERT_EQUAL(Orientation::LandscapeFlipped, o.update(0.6f, 0, 1.0f, t));  // flat
    TEST_ASSERT_EQUAL(Orientation::LandscapeFlipped, o.update(0.2f, 0, 0.5f, 6000));  // small tilt
    TEST_ASSERT_EQUAL(Orientation::LandscapeFlipped, o.update(0.2f, 0, 0.5f, 8000));
}

int main(int, char**) {
    UNITY_BEGIN();
    RUN_TEST(test_parser_mode_line);
    RUN_TEST(test_parser_crlf_and_conn);
    RUN_TEST(test_parser_ignores_noise);
    RUN_TEST(test_parser_drops_overlong);
    RUN_TEST(test_parser_restarts_at_a_new_prefix);
    RUN_TEST(test_loom_maps_gpio13_to_io0_orange);
    RUN_TEST(test_loom_unknown_gpio);
    RUN_TEST(test_led_hides_clock);
    RUN_TEST(test_lines_without_a_gpio_are_skipped);
    RUN_TEST(test_starts_on_pick);
    RUN_TEST(test_guide_steps_from_tables);
    RUN_TEST(test_back_from_first_step_returns_to_pick);
    RUN_TEST(test_board_wins_over_guide);
    RUN_TEST(test_same_mode_resent_keeps_the_guide);
    RUN_TEST(test_hiz_from_every_screen);
    RUN_TEST(test_link_lost_after_12s);
    RUN_TEST(test_overview_lists_all_ten_loom_wires);
    RUN_TEST(test_overview_pages_long_lists);
    RUN_TEST(test_overview_drops_unused_loom_wires_when_pins_are_off_it);
    RUN_TEST(test_adapter_screen_then_mode_change_goes_to_overview);
    RUN_TEST(test_show_overview_from_pick);
    RUN_TEST(test_board_label_says_last_seen_when_unlinked);
    RUN_TEST(test_board_page_vout_follows_the_guide);
    RUN_TEST(test_board_page_notes_pins_off_the_loom);
    RUN_TEST(test_every_bit_pirate_mode_with_wires_has_a_guide);
    RUN_TEST(test_jtag_wiring_page_lights_all_eight_wires);
    RUN_TEST(test_led_wiring_page_shows_the_devkit_5v_pin);
    RUN_TEST(test_can_wiring_page_and_board_status);
    RUN_TEST(test_dio_board_page_shows_the_pins_dio_touched);
    RUN_TEST(test_hiz_pending_can_be_left);
    RUN_TEST(test_wired_rows_light_the_guide_pins);
    RUN_TEST(test_wired_board_status);
    RUN_TEST(test_orientation_starts_in_portrait);
    RUN_TEST(test_orientation_flips_after_1s);
    RUN_TEST(test_orientation_ignores_wobble);
    RUN_TEST(test_orientation_flat_keeps_last);
    RUN_TEST(test_orientation_portrait_both_ways);
    return UNITY_END();
}
