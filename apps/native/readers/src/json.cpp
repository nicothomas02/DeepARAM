#include "readers/json.h"

#include <cstdio>
#include <cstdlib>

namespace readers::json {

namespace {
const Value& null_value() {
  static const Value v;
  return v;
}

struct Parser {
  std::string_view s;
  size_t i = 0;
  bool ok = true;
  int depth = 0;

  void ws() {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t')) ++i;
  }
  bool eat(char c) {
    ws();
    if (i < s.size() && s[i] == c) {
      ++i;
      return true;
    }
    return false;
  }
  static void utf8(std::string& out, uint32_t cp) {
    if (cp < 0x80) {
      out += static_cast<char>(cp);
    } else if (cp < 0x800) {
      out += static_cast<char>(0xC0 | (cp >> 6));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else if (cp < 0x10000) {
      out += static_cast<char>(0xE0 | (cp >> 12));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else {
      out += static_cast<char>(0xF0 | (cp >> 18));
      out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    }
  }
  uint32_t hex4() {
    if (i + 4 > s.size()) {
      ok = false;
      return 0;
    }
    uint32_t v = 0;
    for (int k = 0; k < 4; ++k) {
      char c = s[i++];
      v <<= 4;
      if (c >= '0' && c <= '9') v |= c - '0';
      else if (c >= 'a' && c <= 'f') v |= c - 'a' + 10;
      else if (c >= 'A' && c <= 'F') v |= c - 'A' + 10;
      else ok = false;
    }
    return v;
  }
  std::string string() {
    std::string out;
    // opening quote already eaten
    while (i < s.size()) {
      char c = s[i++];
      if (c == '"') return out;
      if (c == '\\') {
        if (i >= s.size()) break;
        char e = s[i++];
        switch (e) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            uint32_t cp = hex4();
            if (cp >= 0xD800 && cp < 0xDC00 && i + 6 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
              i += 2;
              uint32_t lo = hex4();
              cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            }
            utf8(out, cp);
            break;
          }
          default: ok = false; return out;
        }
      } else {
        out += c;
      }
    }
    ok = false;
    return out;
  }
  Value value() {
    Value v;
    if (++depth > 200) {
      ok = false;
      return v;
    }
    ws();
    if (i >= s.size()) {
      ok = false;
      return v;
    }
    char c = s[i];
    if (c == '{') {
      ++i;
      v.type = Value::Type::Object;
      if (!eat('}')) {
        do {
          ws();
          if (!eat('"')) {
            ok = false;
            break;
          }
          std::string k = string();
          if (!eat(':')) {
            ok = false;
            break;
          }
          v.obj.emplace_back(std::move(k), value());
        } while (ok && eat(','));
        if (ok && !eat('}')) ok = false;
      }
    } else if (c == '[') {
      ++i;
      v.type = Value::Type::Array;
      if (!eat(']')) {
        do v.arr.push_back(value());
        while (ok && eat(','));
        if (ok && !eat(']')) ok = false;
      }
    } else if (c == '"') {
      ++i;
      v.type = Value::Type::String;
      v.str = string();
    } else if (s.substr(i, 4) == "true") {
      i += 4;
      v.type = Value::Type::Bool;
      v.b = true;
    } else if (s.substr(i, 5) == "false") {
      i += 5;
      v.type = Value::Type::Bool;
    } else if (s.substr(i, 4) == "null") {
      i += 4;
    } else {
      size_t start = i;
      while (i < s.size() && (std::isdigit(static_cast<unsigned char>(s[i])) || s[i] == '-' || s[i] == '+' ||
                              s[i] == '.' || s[i] == 'e' || s[i] == 'E'))
        ++i;
      if (i == start) {
        ok = false;
      } else {
        std::string num(s.substr(start, i - start));
        char* end = nullptr;
        v.num = std::strtod(num.c_str(), &end);
        v.type = Value::Type::Number;
        if (end != num.c_str() + num.size()) ok = false;
      }
    }
    --depth;
    return v;
  }
};

void dump_to(const Value& v, std::string& out) {
  switch (v.type) {
    case Value::Type::Null: out += "null"; break;
    case Value::Type::Bool: out += v.b ? "true" : "false"; break;
    case Value::Type::Number: {
      char buf[40];
      if (v.num == static_cast<double>(static_cast<int64_t>(v.num)) && v.num > -9e15 && v.num < 9e15)
        std::snprintf(buf, sizeof buf, "%lld", static_cast<long long>(v.num));
      else
        std::snprintf(buf, sizeof buf, "%.17g", v.num);
      out += buf;
      break;
    }
    case Value::Type::String: out += quote(v.str); break;
    case Value::Type::Array:
      out += '[';
      for (size_t k = 0; k < v.arr.size(); ++k) {
        if (k) out += ',';
        dump_to(v.arr[k], out);
      }
      out += ']';
      break;
    case Value::Type::Object:
      out += '{';
      for (size_t k = 0; k < v.obj.size(); ++k) {
        if (k) out += ',';
        out += quote(v.obj[k].first);
        out += ':';
        dump_to(v.obj[k].second, out);
      }
      out += '}';
      break;
  }
}
}  // namespace

const Value& Value::operator[](std::string_view key) const {
  if (type != Type::Object) return null_value();
  for (const auto& [k, v] : obj)
    if (k == key) return v;
  return null_value();
}

const Value& Value::operator[](size_t i) const {
  if (type != Type::Array || i >= arr.size()) return null_value();
  return arr[i];
}

const std::string& Value::as_str() const {
  static const std::string empty;
  return type == Type::String ? str : empty;
}

Value parse(std::string_view text, bool* ok) {
  Parser p{text};
  Value v = p.value();
  p.ws();
  if (p.i != text.size()) p.ok = false;
  if (ok) *ok = p.ok;
  return p.ok ? v : Value{};
}

std::string quote(std::string_view s) {
  std::string out = "\"";
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char buf[8];
          std::snprintf(buf, sizeof buf, "\\u%04x", c);
          out += buf;
        } else {
          out += static_cast<char>(c);
        }
    }
  }
  out += '"';
  return out;
}

std::string dump(const Value& v) {
  std::string out;
  dump_to(v, out);
  return out;
}

}  // namespace readers::json
