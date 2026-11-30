// web/src/lib/engine/first-buys.ts: buy order from what an item does (growing items first, penetration after the first
// two legendaries). One list for the site card and the apps' path.
#include <cmath>

#include "engine_impl.hpp"

namespace deeparam::eng {

namespace {

/** Mayhem copies (223031) count as the item (3031). first-buys.ts's own base(), not core's. */
double fb_base(double id) { return id >= 100000 ? std::fmod(id, 10000.0) : id; }

}  // namespace

Ids first_buy_order(const Ids& ids) {
  long j = -1;
  for (size_t n = 0; n < ids.size(); ++n)
    if (FIRST_BUYS.has(fb_base(ids[n]))) { j = static_cast<long>(n); break; }
  if (j <= 0) return ids;
  Ids out{ids[static_cast<size_t>(j)]};
  for (size_t n = 0; n < ids.size(); ++n) if (static_cast<long>(n) != j) out.push_back(ids[n]);
  return out;
}

Val late_buy_order(const Val& list, const std::function<double(const Val&)>& id, const std::function<bool(const Val&)>& is_boots,
                   double slots, const std::function<bool(const Val&)>& fixed) {
  const js::Arr& xs = list.items();
  std::vector<size_t> open;
  for (size_t i = 0; i < xs.size(); ++i)
    if (!(is_boots(xs[i]) || (fixed && fixed(xs[i])))) open.push_back(i);
  js::Arr seq;
  for (size_t i : open) seq.push_back(xs[i]);
  js::Arr out, held;
  for (const auto& x : seq) {
    if (static_cast<double>(out.size()) < slots && LATE_BUYS.has(fb_base(id(x)))) { held.push_back(x); continue; }
    out.push_back(x);
    if (static_cast<double>(out.size()) >= slots && !held.empty()) {
      for (const auto& h : held) out.push_back(h);
      held.clear();
    }
  }
  for (const auto& h : held) out.push_back(h);
  js::Arr res = xs;
  for (size_t n = 0; n < open.size(); ++n) res[open[n]] = out[n];
  return Val(std::move(res));
}

Ids card_buy_order(const Ids& ids_, const std::function<bool(double)>& is_boots) {
  const Val list = late_buy_order(
      val(ids_), [](const Val& x) { return x.num(); }, [&](const Val& x) { return is_boots(x.num()); });
  return first_buy_order(ids(list));
}

}  // namespace deeparam::eng
