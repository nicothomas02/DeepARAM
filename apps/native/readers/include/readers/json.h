// A small JSON reader (DOM), enough for Live Client Data, the augment name feed and test fixtures. No exceptions:
// a parse error gives a null value. Numbers are doubles (augment ids and pixel values fit exactly).
#pragma once

#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace readers::json {

struct Value {
  enum class Type { Null, Bool, Number, String, Array, Object };
  Type type = Type::Null;
  bool b = false;
  double num = 0;
  std::string str;
  std::vector<Value> arr;
  std::vector<std::pair<std::string, Value>> obj;  // insertion order kept

  bool is_null() const { return type == Type::Null; }
  bool is_array() const { return type == Type::Array; }
  bool is_object() const { return type == Type::Object; }
  bool is_number() const { return type == Type::Number; }
  bool is_string() const { return type == Type::String; }
  /// Member by key (a shared null when missing or not an object).
  const Value& operator[](std::string_view key) const;
  /// Element by index (a shared null when out of range).
  const Value& operator[](size_t i) const;
  size_t size() const { return type == Type::Array ? arr.size() : type == Type::Object ? obj.size() : 0; }
  double as_num(double fallback = 0) const { return type == Type::Number ? num : fallback; }
  int64_t as_int(int64_t fallback = 0) const { return type == Type::Number ? static_cast<int64_t>(num) : fallback; }
  bool as_bool(bool fallback = false) const { return type == Type::Bool ? b : fallback; }
  const std::string& as_str() const;
};

/// Parses a whole document. On error returns a null Value and sets *ok to false (when given).
Value parse(std::string_view text, bool* ok = nullptr);

/// Writes a value back as compact JSON (strings escaped).
std::string dump(const Value& v);
/// Escapes a string as a JSON string literal (with quotes).
std::string quote(std::string_view s);

}  // namespace readers::json
