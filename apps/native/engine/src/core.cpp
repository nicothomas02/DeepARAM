// build-engine.ts lines 1-345: rules, small helpers, item limits and substitutes, held forms.
#include <cmath>
#include <mutex>
#include <stdexcept>
#include <unordered_map>

#include "embedded.hpp"
#include "engine_impl.hpp"

namespace deeparam::eng {

const char* const ENGINE_VERSION = "1.4.104";

namespace {

struct DataCache {
  std::unordered_map<std::string, Val> files;
  Val rules;
  std::unordered_map<std::string, bool> on;
};

DataCache& cache() {
  static DataCache* c = [] {
    auto* d = new DataCache();
    for (const auto& f : embedded_files()) d->files.emplace(f.name, js::parse(std::string_view(f.data, f.size)));
    d->rules = d->files.at("rules");
    for (const auto& [name, r] : d->rules.entries()) d->on.emplace(name, r.get("on").truthy());
    return d;
  }();
  return *c;
}

}  // namespace

const Val& data(std::string_view name) {
  auto& c = cache();
  auto it = c.files.find(std::string(name));
  if (it == c.files.end()) throw std::runtime_error("engine data file missing: " + std::string(name));
  return it->second;
}

bool rule(std::string_view name) {
  auto& c = cache();
  auto it = c.on.find(std::string(name));
  if (it == c.on.end()) throw std::runtime_error("unknown rule: " + std::string(name));
  return it->second;
}

const Val& rules_table() { return cache().rules; }

Ids ids(const Val& arr) {
  Ids out;
  out.reserve(arr.size());
  for (const auto& x : arr.items()) out.push_back(x.num_coerce());
  return out;
}

Val val(const Ids& xs) {
  js::Arr a;
  a.reserve(xs.size());
  for (double x : xs) a.emplace_back(x);
  return Val(std::move(a));
}

bool includes(const Ids& xs, double x) {
  for (double y : xs) if (y == x || (x != x && y != y)) return true;
  return false;
}

double index_of(const Ids& xs, double x) {
  for (size_t i = 0; i < xs.size(); ++i) if (xs[i] == x) return static_cast<double>(i);
  return -1;
}

std::string key(double id) { return js::num_str(id); }

// ---------------------------------------------------------------------------------------------------------------

std::optional<std::string> key_in(const Val& obj, std::string_view champ) {
  // obj && champ ? Object.keys(obj).find(...) : undefined
  if (!obj.truthy() || champ.empty()) return std::nullopt;
  const std::string want = js::lower(champ);
  for (const auto& k : obj.keys()) if (js::lower(k) == want) return k;
  return std::nullopt;
}

std::string key_in_or(const Val& obj, std::string_view champ) { return key_in(obj, champ).value_or(""); }

std::optional<double> icon_id(double n) {
  static const NumMap<double> m = [] {
    NumMap<double> x;
    x.set(667666, 6676); x.set(447111, 2501); x.set(663060, 3131); x.set(667109, 6035); x.set(447104, 4402); x.set(773348, 3364);
    return x;
  }();
  const double* p = m.find(n);
  return p ? std::optional<double>(*p) : std::nullopt;
}

double item_id(const Val& icon) {
  // Number((String(icon ?? "").match(/(\d+)\.png$/) ?? [])[1])
  const std::string s = icon.nullish() ? std::string() : js::to_string(icon);
  double n = std::nan("");
  if (s.size() >= 5 && s.compare(s.size() - 4, 4, ".png") == 0) {
    size_t end = s.size() - 4, i = end;
    while (i > 0 && s[i - 1] >= '0' && s[i - 1] <= '9') --i;
    if (i < end) n = Val(s.substr(i, end - i)).num_coerce();
  }
  if (auto m = icon_id(n)) return *m;
  return std::fmod(n, 10000.0);
}

double base(double id) { return std::fmod(id, 10000.0); }

const NumMap<double>& TRANSFORMED_FROM() {
  static const NumMap<double> m = [] {
    NumMap<double> x;
    x.set(3040, 3003); x.set(3042, 3004); x.set(3121, 3119); x.set(2530, 2526); x.set(3160, 3154);
    return x;
  }();
  return m;
}

double owned_id(double id) {
  const double b = base(id);
  const double* p = TRANSFORMED_FROM().find(b);
  return p ? *p : b;
}

namespace {
const char* transformed_name(double id) {
  if (id == 3040) return "Seraph's Embrace";
  if (id == 3042) return "Muramana";
  if (id == 3121) return "Fimbulwinter";
  if (id == 2530) return "Diadem of Songs";
  if (id == 3160) return "Feral Flare";
  return nullptr;
}
}  // namespace

Val held_form(const Val& it, const Ids& items, const Val& k) {
  const double id = item_id(it.get("icon"));
  std::optional<double> held;
  for (double x0 : items) {
    double x = base(x0);
    if (x != id && owned_id(x) == owned_id(id)) { held = x; break; }
  }
  if (!held) return it;
  // k?.recipes[held]?.[0] ?? TRANSFORMED_NAMES[held]
  Val name = k.get("recipes").get(*held).get(0);
  if (name.nullish()) {
    const char* t = transformed_name(*held);
    name = t ? Val(t) : Val();
  }
  if (!name.truthy()) return it;
  Val out = js::spread(it);
  out.set("name", name);
  Val icon = it.get("icon");
  if (icon.truthy()) {
    // it.icon.replace(/(\d*?)(\d{4})\.png$/, (_m, pre) => `${pre}${held}.png`)
    const std::string s = js::to_string(icon);
    std::string r = s;
    if (s.size() >= 4 && s.compare(s.size() - 4, 4, ".png") == 0) {
      size_t end = s.size() - 4, i = end;
      while (i > 0 && s[i - 1] >= '0' && s[i - 1] <= '9') --i;
      if (end - i >= 4) r = s.substr(0, i) + s.substr(i, end - i - 4) + js::num_str(*held) + ".png";
    }
    out.set("icon", Val(r));
  } else {
    out.set("icon", icon);
  }
  return out;
}

std::string champ_key(std::string_view s) { return js::only_az(s); }
std::string name_key(std::string_view s) { return js::only_az09(s); }
std::string headliner_key(const Val& h) { return h.nullish() ? std::string() : js::only_az(js::to_string(h)); }

ItemSet ItemSet::owned(const Ids& items) {
  ItemSet s;
  s.owned_ids = true;
  for (double x : items) s.s.add(owned_id(x));
  return s;
}

ItemSet ItemSet::plain(const Ids& items) {
  ItemSet s;
  for (double x : items) s.s.add(x);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// Item limits and substitutes

ItemRules item_rules(const Val& k, const Ids& taken) {
  auto groups = std::make_shared<NumMap<std::vector<double>>>();
  // lifted groups (their augment taken): each lifted item gets a group of its own shared by every unlifted member
  std::vector<Ids> lifted;
  for (const auto& g : k.get("liftedLimits").items()) {
    const Ids items = ids(g.get("items"));
    bool by = false;
    for (double a : ids(g.get("by"))) if (includes(taken, a)) { by = true; break; }
    if (!by) { lifted.push_back(items); continue; }
    Ids own;
    for (double i : ids(js::coalesce(g.get("lift"), g.get("items")))) if (includes(items, i)) own.push_back(i);
    for (double i : own) {
      Ids grp{i};
      for (double x : items) if (!includes(own, x)) grp.push_back(x);
      lifted.push_back(grp);
    }
  }
  if (rule("itemLimits")) {
    std::vector<Ids> all;
    for (const auto& g : k.get("limits").items()) all.push_back(ids(g));
    for (auto& g : lifted) all.push_back(g);
    for (size_t n = 0; n < all.size(); ++n)
      for (double id : all[n]) {
        std::vector<double> cur = groups->get_or(base(id), {});
        cur.push_back(static_cast<double>(n));
        groups->set(base(id), cur);
      }
  }
  auto subs = std::make_shared<js::StrSet>();
  if (rule("substitutes"))
    for (const auto& p : k.get("substitutes").items()) {
      double a = base(p.get(0).num_coerce()), b = base(p.get(1).num_coerce());
      subs->add(js::num_str(std::fmin(a, b)) + "-" + js::num_str(std::fmax(a, b)));
    }
  ItemRules r;
  r.clash = [groups](double a, double b) {
    if (base(a) == base(b)) return false;
    const auto* ga = groups->find(base(a));
    const auto* gb = groups->find(base(b));
    if (!ga || !gb) return false;
    for (double g : *ga) for (double h : *gb) if (g == h) return true;
    return false;
  };
  r.substitute = [subs](double a, double b) {
    const double x = base(a), y = base(b);
    // Math.min / Math.max: NaN poisons both, which never matches a stored pair
    if (x != x || y != y) return subs->has("NaN-NaN");
    return subs->has(js::num_str(std::fmin(x, y)) + "-" + js::num_str(std::fmax(x, y)));
  };
  return r;
}

}  // namespace deeparam::eng
