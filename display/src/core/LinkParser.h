#pragma once

// The Bit Pirate -> screen link: text lines "BP1|<KIND>|field|field…\n" at
// 115200 8N1, at most 200 bytes. See the plan's "Link protocol". Pure C++:
// no Arduino, tested natively.

#include <optional>
#include <string>
#include <vector>

namespace core {

constexpr size_t MAX_LINE = 200;

struct LinkMsg {
    enum Kind { Mode, Conn, Adapter, Heartbeat } kind;
    // Everything after the kind: MODE -> {mode, mapping…}; CONN -> {USB} or
    // {WIFI, ip}; ADAPTER -> {name, description, detail…}; HB -> {}.
    std::vector<std::string> fields;
};

class LinkParser {
public:
    // One byte in; a message when it completes a valid line. Lines that are
    // too long, do not start with "BP1|", or name an unknown kind are dropped.
    std::optional<LinkMsg> feed(char c);

private:
    std::string line;
    bool overflow = false;
};

std::vector<std::string> split(const std::string& text, char sep);

}  // namespace core
