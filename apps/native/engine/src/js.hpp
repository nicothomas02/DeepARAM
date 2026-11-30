// JavaScript value semantics for the C++ build engine (stage E of the native rebuild, Nico 2026-11-29 "C++ for both").
//
// The engine's inputs are the site's JSON feeds and its answers are JSON that must match the TypeScript engine byte for
// byte (JSON.stringify), so values keep JavaScript's rules where they show in the output:
//   - objects list integer-like keys first, ascending, then the other keys in insertion order (ES2015 OrdinaryOwnPropertyKeys);
//   - numbers print with ECMAScript Number::toString (shortest round-trip digits);
//   - JSON.stringify drops undefined properties, writes undefined array slots and non-finite numbers as null;
//   - objects and arrays are references (the engine mutates ranked rows in place, as the TS does).
// Everything else (loops, sets, numbers) is plain C++.
#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace deeparam::js {

struct Val;
struct Obj;
using Arr = std::vector<Val>;

struct StrHash {
  using is_transparent = void;
  size_t operator()(std::string_view s) const noexcept { return std::hash<std::string_view>{}(s); }
};

enum class T : uint8_t { Undef, Null, Bool, Num, Str, Arr, Obj };

/** A JavaScript value. Primitives are held inline; arrays and objects are shared references, as in JS. */
struct Val {
  T t = T::Undef;
  bool b = false;
  double n = 0;
  std::shared_ptr<std::string> s;  // T::Str (shared: copying a Val never copies text)
  std::shared_ptr<Arr> a;          // T::Arr
  std::shared_ptr<Obj> o;          // T::Obj

  Val() = default;
  Val(std::nullptr_t) : t(T::Null) {}
  Val(bool v) : t(T::Bool), b(v) {}
  Val(double v) : t(T::Num), n(v) {}
  Val(int v) : t(T::Num), n(v) {}
  Val(long v) : t(T::Num), n(static_cast<double>(v)) {}
  Val(long long v) : t(T::Num), n(static_cast<double>(v)) {}
  Val(unsigned v) : t(T::Num), n(v) {}
  Val(unsigned long v) : t(T::Num), n(static_cast<double>(v)) {}
  Val(unsigned long long v) : t(T::Num), n(static_cast<double>(v)) {}
  Val(const char* v) : t(T::Str), s(std::make_shared<std::string>(v)) {}
  Val(std::string v) : t(T::Str), s(std::make_shared<std::string>(std::move(v))) {}
  Val(std::string_view v) : t(T::Str), s(std::make_shared<std::string>(v)) {}
  Val(Arr v) : t(T::Arr), a(std::make_shared<Arr>(std::move(v))) {}
  Val(std::shared_ptr<Arr> v) : t(T::Arr), a(std::move(v)) {}
  Val(std::shared_ptr<Obj> v) : t(T::Obj), o(std::move(v)) {}
  template <class X>
  Val(const std::vector<X>& v) : t(T::Arr), a(std::make_shared<Arr>(v.begin(), v.end())) {}

  static Val undef() { return Val(); }
  static Val null() { return Val(nullptr); }
  static Val arr(std::initializer_list<Val> xs = {}) { return Val(Arr(xs)); }
  /** A new object; keys in the order given (as an object literal, integer-like keys still list first). */
  static Val obj(std::initializer_list<std::pair<std::string, Val>> kv = {});

  bool undef_() const { return t == T::Undef; }
  bool is_undef() const { return t == T::Undef; }
  bool is_null() const { return t == T::Null; }
  /** null or undefined (the left side of ?? / ?.). */
  bool nullish() const { return t == T::Undef || t == T::Null; }
  bool is_num() const { return t == T::Num; }
  bool is_str() const { return t == T::Str; }
  bool is_arr() const { return t == T::Arr; }
  bool is_obj() const { return t == T::Obj; }
  bool is_bool() const { return t == T::Bool; }
  /** JavaScript truthiness. */
  bool truthy() const;
  explicit operator bool() const { return truthy(); }

  /** The number (NaN unless a number; JS Number() for the rest is num_coerce). */
  double num() const { return t == T::Num ? n : (t == T::Bool ? (b ? 1 : 0) : num_coerce()); }
  double num_coerce() const;
  /** x ?? d for a number. */
  double num_or(double d) const { return nullish() ? d : num(); }
  int id() const { return static_cast<int>(num()); }
  const std::string& str() const;
  std::string str_or(std::string_view d) const { return nullish() ? std::string(d) : str(); }

  // ---- property access: any non-object gives undefined (optional chaining) ----
  Val get(std::string_view key) const;
  Val get(double key) const;  // obj[number] (key as JS ToString) or arr[index]
  Val get(int key) const { return get(static_cast<double>(key)); }
  Val get(size_t key) const { return get(static_cast<double>(key)); }
  Val operator[](std::string_view key) const { return get(key); }
  Val operator[](const char* key) const { return get(std::string_view(key)); }
  Val operator[](double key) const { return get(key); }
  Val operator[](int key) const { return get(key); }
  Val operator[](size_t key) const { return get(key); }
  bool has(std::string_view key) const;  // own property present (even if its value is undefined)
  void set(std::string_view key, Val v) const;
  void set(double key, Val v) const;
  void set(int key, Val v) const { set(static_cast<double>(key), std::move(v)); }

  // ---- arrays ----
  size_t size() const;  // array length (0 for a non-array)
  const Arr& items() const;  // the array's elements (an empty array for a non-array)
  Arr& items_mut() const;
  void push(Val v) const;

  /** Object.keys in JS order. */
  std::vector<std::string> keys() const;
  /** Object.entries in JS order. */
  std::vector<std::pair<std::string, Val>> entries() const;
};

/** An object: insertion-ordered properties with an index; integer-like keys list first when enumerated. */
struct Obj {
  std::vector<std::pair<std::string, Val>> props;
  std::unordered_map<std::string, uint32_t, StrHash, std::equal_to<>> index;
  bool int_keys = false;
  mutable std::vector<uint32_t> order_cache;
  mutable bool order_ok = false;

  const Val* find(std::string_view k) const;
  Val* find(std::string_view k);
  void set(std::string_view k, Val v);
  /** Property positions in JS enumeration order. */
  const std::vector<uint32_t>& order() const;
};

/** Whether a property key is an array index (canonical integer 0..2^32-2), which JS lists first. */
bool is_index_key(std::string_view k);

// ---- conversions ----
/** ECMAScript Number::toString(x). */
std::string num_str(double x);
/** String(v) for the values the engine prints. */
std::string to_string(const Val& v);
/** Number.prototype.toFixed(digits). */
std::string to_fixed(double x, int digits);
/** JSON.parse. Throws std::runtime_error on malformed input. */
Val parse(std::string_view text);
/** JSON.stringify(v) ("undefined" text is returned as "null", as the native host does with ?? "null"). */
std::string stringify(const Val& v);

// ---- operators the engine uses ----
/** Math.round: half up toward +Infinity. */
double math_round(double x);
/** Math.exp exactly as V8 computes it (fdlibm e_exp.c, base/ieee754.cc), so native and WASM agree with node bit for bit. */
double math_exp(double x);
/** a === b (objects and arrays by reference). */
bool strict_eq(const Val& x, const Val& y);
/** SameValueZero (Array.prototype.includes). */
bool same_value_zero(const Val& x, const Val& y);
/** { ...a } (own enumerable properties, JS order). */
Val spread(const Val& a);
/** { ...a, ...b }. */
Val merge(const Val& a, const Val& b);
/** [...a] for an array. */
Val copy_arr(const Val& a);
/** x ?? y */
inline Val coalesce(const Val& x, const Val& y) { return x.nullish() ? y : x; }
/** x || y */
inline Val or_(const Val& x, const Val& y) { return x.truthy() ? x : y; }

/** ASCII lower case (JS toLowerCase on the engine's ASCII names). */
std::string lower(std::string_view s);
/** s with every byte not in [a-z] dropped (after lower): .toLowerCase().replace(/[^a-z]/g, ""). */
std::string only_az(std::string_view s);
/** .toLowerCase().replace(/[^a-z0-9]/g, ""). */
std::string only_az09(std::string_view s);
/** s.replace(/\d+\.png$/, "") */
std::string strip_png_id(std::string_view s);
bool starts_with(std::string_view s, std::string_view p);
std::string join(const std::vector<std::string>& xs, std::string_view sep);

// ---- ordered containers (JS Set / Map iteration order) ----
/** Hash and equality for numbers as JS Set/Map keys (SameValueZero: NaN equals NaN, -0 equals 0). */
struct NumHash {
  size_t operator()(double x) const noexcept {
    if (x != x) return 0x7ff8;
    if (x == 0) return 0;
    return std::hash<double>{}(x);
  }
};
struct NumEq {
  bool operator()(double a, double b) const noexcept { return a == b || (a != a && b != b); }
};

template <class K, class H = std::hash<K>, class E = std::equal_to<K>>
struct OSet {
  std::vector<K> order;
  std::unordered_set<K, H, E> in;
  OSet() = default;
  template <class It>
  OSet(It b, It e) { for (; b != e; ++b) add(*b); }
  OSet(std::initializer_list<K> xs) { for (const auto& x : xs) add(x); }
  explicit OSet(const std::vector<K>& xs) { for (const auto& x : xs) add(x); }
  void add(const K& k) { if (in.insert(k).second) order.push_back(k); }
  bool has(const K& k) const { return in.count(k) > 0; }
  size_t size() const { return order.size(); }
  bool empty() const { return order.empty(); }
  auto begin() const { return order.begin(); }
  auto end() const { return order.end(); }
  void clear() { order.clear(); in.clear(); }
  void erase(const K& k) {
    if (in.erase(k)) for (auto it = order.begin(); it != order.end(); ++it) if (E{}(*it, k)) { order.erase(it); break; }
  }
};

template <class K, class V, class H = std::hash<K>, class E = std::equal_to<K>>
struct OMap {
  std::vector<std::pair<K, V>> order;
  std::unordered_map<K, size_t, H, E> at_;
  bool has(const K& k) const { return at_.count(k) > 0; }
  /** get or nullptr */
  const V* find(const K& k) const { auto it = at_.find(k); return it == at_.end() ? nullptr : &order[it->second].second; }
  V* find(const K& k) { auto it = at_.find(k); return it == at_.end() ? nullptr : &order[it->second].second; }
  void set(const K& k, V v) {
    auto it = at_.find(k);
    if (it != at_.end()) order[it->second].second = std::move(v);
    else { at_.emplace(k, order.size()); order.emplace_back(k, std::move(v)); }
  }
  V get_or(const K& k, V d) const { auto p = find(k); return p ? *p : d; }
  size_t size() const { return order.size(); }
  auto begin() const { return order.begin(); }
  auto end() const { return order.end(); }
  void erase(const K& k) {
    auto it = at_.find(k);
    if (it == at_.end()) return;
    order.erase(order.begin() + static_cast<long>(it->second));
    at_.clear();
    for (size_t i = 0; i < order.size(); ++i) at_.emplace(order[i].first, i);
  }
};

/** Set<number> / Map<number, V> in JS order. */
using NumSet = OSet<double, NumHash, NumEq>;
template <class V>
using NumMap = OMap<double, V, NumHash, NumEq>;
using StrSet = OSet<std::string>;
template <class V>
using StrMap = OMap<std::string, V>;

/** Array.prototype.sort with a comparator returning a number (stable, as V8's TimSort). */
template <class X, class F>
void sort_by(std::vector<X>& xs, F cmp);

/** Math.max(...xs) / Math.min(...xs) (-Infinity / Infinity for none; NaN if any is NaN). */
double max_of(const std::vector<double>& xs);
double min_of(const std::vector<double>& xs);

}  // namespace deeparam::js

#include <algorithm>
#include <cmath>

namespace deeparam::js {
template <class X, class F>
void sort_by(std::vector<X>& xs, F cmp) {
  // V8's TimSort puts x before y only when cmp(x, y) < 0 (NaN and >= 0 keep the order: stable). Same here.
  std::stable_sort(xs.begin(), xs.end(), [&](const X& a, const X& b) { return cmp(a, b) < 0; });
}
}  // namespace deeparam::js
