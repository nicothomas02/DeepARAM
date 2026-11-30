#include "js.hpp"

#include <cctype>
#include <cstdint>
#include <charconv>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <stdexcept>

namespace deeparam::js {

namespace {
const std::string kEmpty;
const Arr kEmptyArr;
thread_local Arr g_scratch;
}  // namespace

Val Val::obj(std::initializer_list<std::pair<std::string, Val>> kv) {
  Val out = new_obj();
  Obj& o = out.ov();
  for (const auto& [k, v] : kv) o.set(k, v);
  return out;
}

bool Val::truthy() const {
  switch (t) {
    case T::Undef:
    case T::Null: return false;
    case T::Bool: return b;
    case T::Num: return !(n == 0 || std::isnan(n));
    case T::Str: return !sv().empty();
    default: return true;
  }
}

double Val::num_coerce() const {
  switch (t) {
    case T::Num: return n;
    case T::Bool: return b ? 1 : 0;
    case T::Null: return 0;
    case T::Str: {
      // Number(" 12 ") etc.: the engine only converts plain decimal keys and ids.
      const std::string& x = sv();
      size_t i = 0, j = x.size();
      while (i < j && std::isspace(static_cast<unsigned char>(x[i]))) ++i;
      while (j > i && std::isspace(static_cast<unsigned char>(x[j - 1]))) --j;
      if (i == j) return 0;
      std::string t2 = x.substr(i, j - i);
      char* end = nullptr;
      double d = std::strtod(t2.c_str(), &end);
      if (end != t2.c_str() + t2.size()) return std::numeric_limits<double>::quiet_NaN();
      return d;
    }
    case T::Arr: {
      if (av().empty()) return 0;
      if (av().size() == 1) return av()[0].num_coerce();
      return std::numeric_limits<double>::quiet_NaN();
    }
    default: return std::numeric_limits<double>::quiet_NaN();
  }
}

const std::string& Val::str() const { return t == T::Str ? sv() : kEmpty; }

Val Val::get(std::string_view key) const {
  if (t == T::Obj) {
    const Val* p = ov().find(key);
    return p ? *p : Val();
  }
  if (t == T::Arr) {
    if (key == "length") return Val(static_cast<double>(av().size()));
    if (is_index_key(key)) {
      size_t i = std::strtoul(std::string(key).c_str(), nullptr, 10);
      return i < av().size() ? av()[i] : Val();
    }
  }
  if (t == T::Str && key == "length") return Val(static_cast<double>(sv().size()));
  return Val();
}

Val Val::get(double key) const {
  if (t == T::Arr) {
    if (key >= 0 && key == std::floor(key) && key < static_cast<double>(av().size())) return av()[static_cast<size_t>(key)];
    return Val();
  }
  if (t == T::Obj) return get(std::string_view(num_str(key)));
  return Val();
}

bool Val::has(std::string_view key) const { return t == T::Obj && ov().find(key) != nullptr; }

void Val::set(std::string_view key, Val v) const {
  if (t == T::Obj) ov().set(key, std::move(v));
  else if (t == T::Arr && is_index_key(key)) {
    size_t i = std::strtoul(std::string(key).c_str(), nullptr, 10);
    if (i >= av().size()) av().resize(i + 1);
    av()[i] = std::move(v);
  }
}

void Val::set(double key, Val v) const {
  if (t == T::Arr && key >= 0 && key == std::floor(key)) {
    size_t i = static_cast<size_t>(key);
    if (i >= av().size()) av().resize(i + 1);
    av()[i] = std::move(v);
  } else if (t == T::Obj) {
    ov().set(num_str(key), std::move(v));
  }
}

size_t Val::size() const { return t == T::Arr ? av().size() : 0; }
const Arr& Val::items() const { return t == T::Arr ? av() : kEmptyArr; }
Arr& Val::items_mut() const {
  if (t == T::Arr) return av();
  g_scratch.clear();
  return g_scratch;
}
void Val::push(Val v) const {
  if (t == T::Arr) av().push_back(std::move(v));
}

std::vector<std::string> Val::keys() const {
  std::vector<std::string> out;
  if (t == T::Obj) {
    ov().each_in_order([&](const auto& kv) { out.push_back(kv.first); });
  } else if (t == T::Arr) {
    for (size_t i = 0; i < av().size(); ++i) out.push_back(std::to_string(i));
  }
  return out;
}

std::vector<std::pair<std::string, Val>> Val::entries() const {
  std::vector<std::pair<std::string, Val>> out;
  if (t == T::Obj) {
    ov().each_in_order([&](const auto& kv) { out.push_back(kv); });
  } else if (t == T::Arr) {
    for (size_t i = 0; i < av().size(); ++i) out.emplace_back(std::to_string(i), av()[i]);
  }
  return out;
}

Val Val::new_obj() {
  Val v;
  v.t = T::Obj;
  v.p = new ObjBox();
  return v;
}

Val Val::new_arr() { return Val(Arr()); }

void destroy_box(T t, Box* b) noexcept {
  switch (t) {
    case T::Str: delete static_cast<StrBox*>(b); break;
    case T::Arr: delete static_cast<ArrBox*>(b); break;
    case T::Obj: delete static_cast<ObjBox*>(b); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Obj

const Val* Obj::find(std::string_view k) const {
  if (!index) {
    for (const auto& p : props) if (p.first == k) return &p.second;
    return nullptr;
  }
  auto it = index->find(k);
  return it == index->end() ? nullptr : &props[it->second].second;
}

Val* Obj::find(std::string_view k) {
  return const_cast<Val*>(static_cast<const Obj*>(this)->find(k));
}

void Obj::set(std::string_view k, Val v) {
  if (Val* p = find(k)) {
    *p = std::move(v);
    return;
  }
  props.emplace_back(std::string(k), std::move(v));
  if (is_index_key(k)) int_keys = true;
  if (props.size() > 8) {
    if (!index) {
      index = std::make_unique<std::unordered_map<std::string, uint32_t, StrHash, std::equal_to<>>>();
      for (uint32_t i = 0; i < props.size(); ++i) index->emplace(props[i].first, i);
    } else {
      index->emplace(props.back().first, static_cast<uint32_t>(props.size() - 1));
    }
  }
  order_ok = false;
}

const std::vector<uint32_t>& Obj::order() const {
  if (order_ok) return order_cache;
  order_cache.clear();
  if (int_keys) {
    std::vector<std::pair<double, uint32_t>> ints;
    for (uint32_t i = 0; i < props.size(); ++i)
      if (is_index_key(props[i].first)) ints.emplace_back(std::strtod(props[i].first.c_str(), nullptr), i);
    std::sort(ints.begin(), ints.end());
    for (const auto& x : ints) order_cache.push_back(x.second);
    for (uint32_t i = 0; i < props.size(); ++i)
      if (!is_index_key(props[i].first)) order_cache.push_back(i);
  } else {
    for (uint32_t i = 0; i < props.size(); ++i) order_cache.push_back(i);
  }
  order_ok = true;
  return order_cache;
}

bool is_index_key(std::string_view k) {
  if (k.empty() || k.size() > 10) return false;
  if (k.size() > 1 && k[0] == '0') return false;
  uint64_t v = 0;
  for (char c : k) {
    if (c < '0' || c > '9') return false;
    v = v * 10 + static_cast<uint64_t>(c - '0');
  }
  return v < 4294967295ull;
}

// ---------------------------------------------------------------------------------------------------------------
// Numbers

std::string num_str(double x) {
  if (std::isnan(x)) return "NaN";
  if (x == 0) return "0";
  if (std::isinf(x)) return x > 0 ? "Infinity" : "-Infinity";
  std::string sign;
  if (x < 0) { sign = "-"; x = -x; }
  // Shortest round-trip digits: d[.ddd]e[+-]XX
  char buf[64];
  auto r = std::to_chars(buf, buf + sizeof buf, x, std::chars_format::scientific);
  std::string sci(buf, r.ptr);
  size_t e = sci.find('e');
  std::string mant = sci.substr(0, e);
  int exp10 = std::atoi(sci.c_str() + e + 1);
  std::string digits;
  for (char c : mant) if (c != '.') digits += c;
  // strip trailing zeros (to_chars shortest has none, but be safe)
  while (digits.size() > 1 && digits.back() == '0') digits.pop_back();
  const int k = static_cast<int>(digits.size());
  const int n = exp10 + 1;  // x = 0.d1d2...dk * 10^n
  std::string out;
  if (k <= n && n <= 21) {
    out = digits + std::string(static_cast<size_t>(n - k), '0');
  } else if (0 < n && n <= 21) {
    out = digits.substr(0, static_cast<size_t>(n)) + "." + digits.substr(static_cast<size_t>(n));
  } else if (-6 < n && n <= 0) {
    out = "0." + std::string(static_cast<size_t>(-n), '0') + digits;
  } else {
    const int ee = n - 1;
    std::string es = (ee >= 0 ? "+" : "-") + std::to_string(ee >= 0 ? ee : -ee);
    if (k == 1) out = digits + "e" + es;
    else out = digits.substr(0, 1) + "." + digits.substr(1) + "e" + es;
  }
  return sign + out;
}

std::string to_fixed(double x, int f) {
  if (std::isnan(x)) return "NaN";
  if (std::fabs(x) >= 1e21) return num_str(x);
  // Exact decimal expansion of the double, then round half up on the magnitude (the spec picks the larger n on a tie).
  bool neg = x < 0;
  double ax = std::fabs(x);
  char buf[1200];
  std::snprintf(buf, sizeof buf, "%.1100f", ax);
  std::string s(buf);
  size_t dot = s.find('.');
  std::string ip = s.substr(0, dot), fp = s.substr(dot + 1);
  std::string keep = ip + fp.substr(0, static_cast<size_t>(f));
  bool up = fp.size() > static_cast<size_t>(f) && fp[static_cast<size_t>(f)] >= '5';
  if (up) {
    int i = static_cast<int>(keep.size()) - 1;
    while (i >= 0) {
      if (keep[static_cast<size_t>(i)] == '9') { keep[static_cast<size_t>(i)] = '0'; --i; }
      else { keep[static_cast<size_t>(i)]++; break; }
    }
    if (i < 0) keep = "1" + keep;
  }
  std::string ipart = keep.substr(0, keep.size() - static_cast<size_t>(f));
  std::string fpart = keep.substr(keep.size() - static_cast<size_t>(f));
  // strip leading zeros of the integer part (keep one)
  size_t nz = ipart.find_first_not_of('0');
  ipart = nz == std::string::npos ? "0" : ipart.substr(nz);
  std::string out = ipart + (f > 0 ? "." + fpart : "");
  return (neg ? "-" : "") + out;
}

// V8's ieee754::exp (fdlibm e_exp.c, plus exp(1) == Math.E). Every step is a plain IEEE double operation, so with
// -ffp-contract=off / fp:precise it gives the same bits everywhere.
double math_exp(double x) {
  static const double one = 1.0, halF[2] = {0.5, -0.5}, huge = 1.0e+300, twom1000 = 9.33263618503218878990e-302,
                      o_threshold = 7.09782712893383973096e+02, u_threshold = -7.45133219101941108420e+02,
                      ln2HI[2] = {6.93147180369123816490e-01, -6.93147180369123816490e-01},
                      ln2LO[2] = {1.90821492927058770002e-10, -1.90821492927058770002e-10},
                      invln2 = 1.44269504088896338700e+00, P1 = 1.66666666666666019037e-01,
                      P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
                      P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08,
                      E = 2.718281828459045;
  uint64_t bits;
  std::memcpy(&bits, &x, sizeof bits);
  uint32_t hx = static_cast<uint32_t>(bits >> 32);
  const uint32_t lx = static_cast<uint32_t>(bits);
  const int xsb = static_cast<int>((hx >> 31) & 1);
  hx &= 0x7fffffff;
  double hi = 0, lo = 0;
  int k = 0;
  if (hx >= 0x40862E42) {
    if (hx >= 0x7ff00000) {
      if (((hx & 0xfffff) | lx) != 0) return x + x;
      return xsb == 0 ? x : 0.0;
    }
    if (x > o_threshold) return huge * huge;
    if (x < u_threshold) return twom1000 * twom1000;
  }
  if (hx > 0x3fd62e42) {
    if (hx < 0x3FF0A2B2) {
      if (x == 1.0) return E;
      hi = x - ln2HI[xsb];
      lo = ln2LO[xsb];
      k = 1 - xsb - xsb;
    } else {
      k = static_cast<int>(invln2 * x + halF[xsb]);
      const double t = k;
      hi = x - t * ln2HI[0];
      lo = t * ln2LO[0];
    }
    x = hi - lo;
  } else if (hx < 0x3e300000) {
    if (huge + x > one) return one + x;
  } else {
    k = 0;
  }
  const double t = x * x;
  double twopk;
  if (k >= -1021) {
    const uint64_t b = static_cast<uint64_t>(0x3ff00000 + (k << 20)) << 32;
    std::memcpy(&twopk, &b, sizeof twopk);
  } else {
    const uint64_t b = static_cast<uint64_t>(0x3ff00000 + ((k + 1000) << 20)) << 32;
    std::memcpy(&twopk, &b, sizeof twopk);
  }
  const double c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k == 0) return one - ((x * c) / (c - 2.0) - x);
  const double y = one - ((lo - (x * c) / (2.0 - c)) - hi);
  if (k >= -1021) {
    if (k == 1024) return y * 2.0 * 8.98846567431157953865e+307;  // 0x1p1023
    return y * twopk;
  }
  return y * twopk * twom1000;
}

double math_round(double x) {
  if (!std::isfinite(x)) return x;
  double r = std::floor(x);
  if (x - r >= 0.5) r += 1;
  if (r == 0 && (x < 0 || std::signbit(x))) return -0.0;
  return r;
}

double max_of(const std::vector<double>& xs) {
  double m = -std::numeric_limits<double>::infinity();
  for (double x : xs) {
    if (std::isnan(x)) return x;
    if (x > m || (x == 0 && m == 0 && !std::signbit(x))) m = x;
  }
  return m;
}

double min_of(const std::vector<double>& xs) {
  double m = std::numeric_limits<double>::infinity();
  for (double x : xs) {
    if (std::isnan(x)) return x;
    if (x < m || (x == 0 && m == 0 && std::signbit(x))) m = x;
  }
  return m;
}

std::string to_string(const Val& v) {
  switch (v.t) {
    case T::Undef: return "undefined";
    case T::Null: return "null";
    case T::Bool: return v.b ? "true" : "false";
    case T::Num: return num_str(v.n);
    case T::Str: return v.sv();
    case T::Arr: {
      std::string out;
      const Arr& xs = v.av();
      for (size_t i = 0; i < xs.size(); ++i) {
        if (i) out += ",";
        const Val& x = xs[i];
        if (!x.nullish()) out += to_string(x);
      }
      return out;
    }
    default: return "[object Object]";
  }
}

bool strict_eq(const Val& x, const Val& y) {
  if (x.t != y.t) return false;
  switch (x.t) {
    case T::Undef:
    case T::Null: return true;
    case T::Bool: return x.b == y.b;
    case T::Num: return x.n == y.n;
    case T::Str: return x.p == y.p || x.sv() == y.sv();
    case T::Arr:
    case T::Obj: return x.p == y.p;
  }
  return false;
}

bool same_value_zero(const Val& x, const Val& y) {
  if (x.t == T::Num && y.t == T::Num && std::isnan(x.n) && std::isnan(y.n)) return true;
  return strict_eq(x, y);
}

Val spread(const Val& a) {
  Val out = Val::new_obj();
  Obj& o = out.ov();
  if (a.t == T::Obj) a.ov().each_in_order([&](const auto& kv) { o.set(kv.first, kv.second); });
  return out;
}

Val merge(const Val& a, const Val& b) {
  Val out = spread(a);
  if (b.t == T::Obj) {
    Obj& o = out.ov();
    b.ov().each_in_order([&](const auto& kv) { o.set(kv.first, kv.second); });
  }
  return out;
}

Val copy_arr(const Val& a) { return Val(Arr(a.items())); }

std::string lower(std::string_view s) {
  std::string out(s);
  for (char& c : out) if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  return out;
}

std::string only_az(std::string_view s) {
  std::string out;
  for (char c : lower(s)) if (c >= 'a' && c <= 'z') out += c;
  return out;
}

std::string only_az09(std::string_view s) {
  std::string out;
  for (char c : lower(s)) if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) out += c;
  return out;
}

std::string strip_png_id(std::string_view s) {
  // /\d+\.png$/
  if (s.size() < 5 || s.substr(s.size() - 4) != ".png") return std::string(s);
  size_t end = s.size() - 4, i = end;
  while (i > 0 && s[i - 1] >= '0' && s[i - 1] <= '9') --i;
  if (i == end) return std::string(s);
  return std::string(s.substr(0, i));
}

bool starts_with(std::string_view s, std::string_view p) { return s.substr(0, p.size()) == p; }

std::string join(const std::vector<std::string>& xs, std::string_view sep) {
  std::string out;
  for (size_t i = 0; i < xs.size(); ++i) {
    if (i) out += sep;
    out += xs[i];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// JSON

namespace {

struct Parser {
  std::string_view s;
  size_t i = 0;

  [[noreturn]] void fail(const char* what) {
    throw std::runtime_error(std::string("JSON: ") + what + " at " + std::to_string(i));
  }
  void ws() {
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t' || s[i] == '\n' || s[i] == '\r')) ++i;
  }
  static void utf8(std::string& out, uint32_t cp) {
    if (cp < 0x80) out += static_cast<char>(cp);
    else if (cp < 0x800) {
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
    if (i + 4 > s.size()) fail("bad \\u escape");
    uint32_t v = 0;
    for (int k = 0; k < 4; ++k) {
      char c = s[i++];
      v <<= 4;
      if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
      else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(c - 'A' + 10);
      else fail("bad hex digit");
    }
    return v;
  }
  std::string str() {
    if (s[i] != '"') fail("expected string");
    ++i;
    std::string out;
    while (true) {
      if (i >= s.size()) fail("unterminated string");
      char c = s[i++];
      if (c == '"') break;
      if (c != '\\') { out += c; continue; }
      if (i >= s.size()) fail("bad escape");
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
          if (cp >= 0xD800 && cp <= 0xDBFF && i + 6 <= s.size() && s[i] == '\\' && s[i + 1] == 'u') {
            size_t save = i;
            i += 2;
            uint32_t lo = hex4();
            if (lo >= 0xDC00 && lo <= 0xDFFF) cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
            else i = save;
          }
          utf8(out, cp);
          break;
        }
        default: fail("bad escape");
      }
    }
    return out;
  }
  Val value() {
    ws();
    if (i >= s.size()) fail("unexpected end");
    char c = s[i];
    if (c == '{') {
      ++i;
      Val out = Val::new_obj();
      Obj& o = out.ov();
      ws();
      if (i < s.size() && s[i] == '}') { ++i; return out; }
      while (true) {
        ws();
        std::string k = str();
        ws();
        if (i >= s.size() || s[i] != ':') fail("expected :");
        ++i;
        o.set(k, value());
        ws();
        if (i < s.size() && s[i] == ',') { ++i; continue; }
        if (i < s.size() && s[i] == '}') { ++i; break; }
        fail("expected , or }");
      }
      o.shrink();
      return out;
    }
    if (c == '[') {
      ++i;
      Arr a;
      ws();
      if (i < s.size() && s[i] == ']') { ++i; return Val(std::move(a)); }
      while (true) {
        a.push_back(value());
        ws();
        if (i < s.size() && s[i] == ',') { ++i; continue; }
        if (i < s.size() && s[i] == ']') { ++i; break; }
        fail("expected , or ]");
      }
      a.shrink_to_fit();
      return Val(std::move(a));
    }
    if (c == '"') return Val(str());
    if (s.substr(i, 4) == "true") { i += 4; return Val(true); }
    if (s.substr(i, 5) == "false") { i += 5; return Val(false); }
    if (s.substr(i, 4) == "null") { i += 4; return Val(nullptr); }
    // number
    size_t st = i;
    if (s[i] == '-') ++i;
    while (i < s.size() && ((s[i] >= '0' && s[i] <= '9') || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || s[i] == '+' || s[i] == '-')) ++i;
    if (st == i) fail("unexpected character");
    std::string num(s.substr(st, i - st));
    char* end = nullptr;
    double d = std::strtod(num.c_str(), &end);
    if (end != num.c_str() + num.size()) fail("bad number");
    return Val(d);
  }
};

void quote(std::string& out, const std::string& s) {
  out += '"';
  for (unsigned char c : s) {
    switch (c) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (c < 0x20) {
          char b[8];
          std::snprintf(b, sizeof b, "\\u%04x", c);
          out += b;
        } else {
          out += static_cast<char>(c);
        }
    }
  }
  out += '"';
}

void write(std::string& out, const Val& v) {
  switch (v.t) {
    case T::Undef:
    case T::Null: out += "null"; return;
    case T::Bool: out += v.b ? "true" : "false"; return;
    case T::Num: out += std::isfinite(v.n) ? num_str(v.n) : "null"; return;
    case T::Str: quote(out, v.sv()); return;
    case T::Arr: {
      out += '[';
      const Arr& xs = v.av();
      for (size_t i = 0; i < xs.size(); ++i) {
        if (i) out += ',';
        write(out, xs[i]);
      }
      out += ']';
      return;
    }
    case T::Obj: {
      out += '{';
      bool first = true;
      v.ov().each_in_order([&](const auto& kv) {
        const auto& [k, x] = kv;
        if (x.t == T::Undef) return;
        if (!first) out += ',';
        first = false;
        quote(out, k);
        out += ':';
        write(out, x);
      });
      out += '}';
      return;
    }
  }
}

}  // namespace

Val parse(std::string_view text) {
  Parser p{text};
  Val v = p.value();
  p.ws();
  if (p.i != text.size()) p.fail("trailing characters");
  return v;
}

std::string stringify(const Val& v) {
  std::string out;
  write(out, v);
  return out;
}

}  // namespace deeparam::js
