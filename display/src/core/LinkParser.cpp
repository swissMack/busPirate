#include "core/LinkParser.h"

namespace core {

std::vector<std::string> split(const std::string& text, char sep) {
    std::vector<std::string> out;
    size_t start = 0;
    while (true) {
        size_t at = text.find(sep, start);
        out.push_back(text.substr(start, at == std::string::npos ? std::string::npos : at - start));
        if (at == std::string::npos) return out;
        start = at + 1;
    }
}

static std::optional<LinkMsg> parseLine(const std::string& line) {
    auto parts = split(line, '|');
    if (parts.size() < 2 || parts[0] != "BP1") return std::nullopt;
    LinkMsg msg;
    const std::string& kind = parts[1];
    if (kind == "MODE" && parts.size() >= 3) msg.kind = LinkMsg::Mode;
    else if (kind == "CONN" && parts.size() >= 3) msg.kind = LinkMsg::Conn;
    else if (kind == "ADAPTER" && parts.size() >= 3) msg.kind = LinkMsg::Adapter;
    else if (kind == "HB") msg.kind = LinkMsg::Heartbeat;
    else return std::nullopt;
    msg.fields.assign(parts.begin() + 2, parts.end());
    return msg;
}

std::optional<LinkMsg> LinkParser::feed(char c) {
    if (c == '\r') return std::nullopt;
    if (c == '\n') {
        std::optional<LinkMsg> out;
        if (!overflow) out = parseLine(line);
        line.clear();
        overflow = false;
        return out;
    }
    if (overflow) return std::nullopt;
    if (line.size() >= MAX_LINE) {
        overflow = true;
        line.clear();
        return std::nullopt;
    }
    line += c;
    // A new "BP1|" inside the line: what came before was a cut-off line or
    // noise with no newline. Start again from it.
    if (line.size() > 4 && line.compare(line.size() - 4, 4, "BP1|") == 0) line.erase(0, line.size() - 4);
    return std::nullopt;
}

}  // namespace core
