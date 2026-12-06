//! Stat Bonus anvils: which stat the player took, from the game's own stat numbers.
//!
//! An anvil offers three stat shards; the player clicks one. Anvils come from the shop (item 6032, 750 gold), from
//! the Stats! augments, and from True Damage's orbs on the death timer (Nico 2026-12-05). A shop anvil is bought and
//! used up in the same instant (the archive's timelines log ITEM_PURCHASED and ITEM_DESTROYED with one timestamp),
//! so it never shows in /playerlist items: counting item 6032 there never fired (no "anvil" line in any input log).
//!
//! So the watcher reads /activeplayer each tick: its gold drops by 750 with the items unchanged when a shop anvil is
//! bought, and its championStats jump by one shard's stats, with items and level unchanged, when the pick is made.
//! A jump must hold two ticks in a row (timed buffs fade) and match a shard in simulator/data/headliners.json, the
//! simulator's own table, so the two never disagree.

use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub const PRICE: f64 = 750.0;
/// Elixirs (500 gold) are used up at once too; their stats (Sorcery's 50 AP, Iron's tenacity) look like a shard's.
const ELIXIR: f64 = 500.0;

/// One shard: the stats it adds, in Live Client Data's championStats names.
#[derive(Debug, Clone)]
pub struct Shard {
    pub key: String,
    pub name: String,
    /// (field, amount); None = it moves the field but by an amount the API scales (bonus attack speed, percents)
    want: Vec<(&'static str, Option<f64>)>,
    /// (field, share of the current value) for percent shards (Health and Size, Move Speed)
    pct: Vec<(&'static str, f64)>,
    /// (field, low, high): a presence-only field whose rise must still fall in this range. Attack speed: a kit's
    /// stacking buff (Irelia's passive, 0.23 to 0.44 at once on 2026-12-06) is far more than a Silver shard's.
    span: Vec<(&'static str, f64, f64)>,
}

/// The simulator's stat names to championStats (Live Client Data /activeplayer).
fn field(stat: &str) -> Option<(&'static str, bool)> {
    // (field, exact): exact = the field moves by the shard's number
    Some(match stat {
        "ap" => ("abilityPower", true),
        "ad" => ("attackDamage", true),
        "hp" => ("maxHealth", true),
        "armor" => ("armor", true),
        "mr" => ("magicResist", true),
        "ah" => ("abilityHaste", true),
        "lethality" => ("physicalLethality", true),
        "magic_pen" => ("magicPenetrationFlat", true),
        "as" => ("attackSpeed", false),
        "crit" => ("critChance", false),
        "crit_damage" => ("critDamage", false),
        "omnivamp" => ("omnivamp", false),
        "armor_pen" => ("armorPenetrationPercent", false),
        "magic_pen_pct" => ("magicPenetrationPercent", false),
        "tenacity" => ("tenacity", false),
        "heal_shield_power" => ("healShieldPower", false),
        _ => return None,
    })
}

pub fn shards() -> &'static [Shard] {
    static S: OnceLock<Vec<Shard>> = OnceLock::new();
    S.get_or_init(|| {
        let v: Value =
            serde_json::from_str(include_str!("../../../../simulator/data/headliners.json")).unwrap_or_default();
        let mut out = Vec::new();
        for (key, a) in v.get("augments").and_then(Value::as_object).into_iter().flatten() {
            if a.get("headliner").and_then(Value::as_str) != Some("anvil") {
                continue;
            }
            let mut want = Vec::new();
            let mut pct = Vec::new();
            let mut span = Vec::new();
            for (stat, n) in a.get("stats").and_then(Value::as_object).into_iter().flatten() {
                if let (Some((f, exact)), Some(n)) = (field(stat), n.as_f64()) {
                    want.push((f, exact.then_some(n)));
                    // bonus attack speed shows times the champion's attack speed ratio (0.6 to 0.8 for most)
                    if f == "attackSpeed" {
                        span.push((f, 0.4 * n, 1.1 * n));
                    }
                }
            }
            for (stat, n) in a.get("effects").and_then(Value::as_object).into_iter().flatten() {
                match (stat.as_str(), n.as_f64()) {
                    ("hp_pct", Some(n)) => pct.push(("maxHealth", n)),
                    ("ms_pct", Some(n)) => pct.push(("moveSpeed", n)),
                    (s, Some(_)) => {
                        if let Some((f, _)) = field(s) {
                            want.push((f, None));
                        }
                    }
                    _ => {}
                }
            }
            let name = a.get("name").and_then(Value::as_str).unwrap_or(key).to_owned();
            out.push(Shard { key: key.clone(), name, want, pct, span });
        }
        out
    })
}

/// How well a stat jump fits a shard: 0 = not at all; more = more of the jump explained, an exact number counting
/// most (a Gold Health shard's 375 beats Health and Size's 15% when both could explain it).
fn fit(s: &Shard, d: &BTreeMap<String, f64>, before: &BTreeMap<String, f64>) -> usize {
    if s.want.is_empty() && s.pct.is_empty() {
        return 0;
    }
    let mut score = 0;
    for (f, n) in &s.want {
        let x = d.get(*f).copied().unwrap_or(0.0);
        match n {
            // AP and health amplifiers (Deathcap, Overgrowth) scale a shard up, never down
            Some(n) if x >= 0.95 * n && x <= 1.45 * n + 1.0 => score += 3,
            // a rise only: a buff running out (an elixir after 3 minutes) lowers stats and is never a pick
            None if x > 1e-6 => score += 1,
            _ => return 0,
        }
    }
    for (f, lo, hi) in &s.span {
        let x = d.get(*f).copied().unwrap_or(0.0);
        if x < *lo || x > *hi {
            return 0;
        }
    }
    for (f, n) in &s.pct {
        let x = d.get(*f).copied().unwrap_or(0.0);
        let b = before.get(*f).copied().unwrap_or(0.0).max(1.0);
        if x / b < 0.8 * n || x / b > 1.3 * n {
            return 0;
        }
        score += 2;
    }
    score
}

/// The shard that best explains a jump, if any does.
pub fn name_jump(d: &BTreeMap<String, f64>, before: &BTreeMap<String, f64>) -> Option<&'static Shard> {
    shards().iter().map(|s| (fit(s, d, before), s)).filter(|(n, _)| *n > 0).max_by_key(|(n, _)| *n).map(|(_, s)| s)
}

/// Stats that only move with items, levels, augments and shards (not health, mana or range).
const STABLE: &[&str] = &[
    "abilityHaste",
    "abilityPower",
    "armor",
    "armorPenetrationPercent",
    "attackDamage",
    "attackSpeed",
    "critChance",
    "critDamage",
    "healShieldPower",
    "magicPenetrationFlat",
    "magicPenetrationPercent",
    "magicResist",
    "maxHealth",
    "moveSpeed",
    "omnivamp",
    "physicalLethality",
    "tenacity",
];

pub fn stats_of(active: &Value) -> BTreeMap<String, f64> {
    let cs = active.get("championStats");
    STABLE.iter().filter_map(|k| Some((k.to_string(), cs?.get(*k)?.as_f64()?))).collect()
}

#[derive(Debug, Clone, PartialEq)]
pub enum Seen {
    /// n shop anvils bought since the last tick (gold down by about 750 each, items unchanged)
    Bought(u32),
    /// a shard taken: its key, and the jump that named it
    Took(String, BTreeMap<String, f64>),
    /// an elixir's buff started (500 gold, then its stats): "wrath" (AD), "sorcery" (AP), "iron" (health), or
    /// "elixir" when the jump doesn't tell
    Elixir(&'static str),
}

/// Which elixir a stat jump is: Wrath gives 30 AD, Sorcery 50 AP, Iron 300 health and 25% tenacity.
pub fn elixir_kind(d: &BTreeMap<String, f64>) -> &'static str {
    let up = |k: &str| d.get(k).is_some_and(|x| *x > 1e-6);
    if up("attackDamage") {
        "wrath"
    } else if up("abilityPower") {
        "sorcery"
    } else if up("maxHealth") || up("tenacity") {
        "iron"
    } else {
        "elixir"
    }
}

#[derive(Default)]
pub struct Watch {
    gold: Option<f64>,
    items: Vec<i64>,
    level: u64,
    base: Option<BTreeMap<String, f64>>,
    pending: Option<BTreeMap<String, f64>>,
    /// an elixir was just bought: its stat jump is not a shard
    elixir: bool,
}

impl Watch {
    /// One tick: gold, items (sorted ids), level, stats. `open` = an anvil screen can be up now (dead, a shop anvil
    /// just bought, or an augment round just offered), so a stat jump is read as a shard only then.
    pub fn tick(
        &mut self,
        gold: f64,
        items: Vec<i64>,
        level: u64,
        stats: BTreeMap<String, f64>,
        open: bool,
    ) -> Vec<Seen> {
        let mut out = Vec::new();
        // a read with no health is the game's empty answer (loading, a respawn frame): taken as the baseline, the next
        // real read looked like one shard giving everything (Morgana 2026-12-06: "Magic Pen shard", +359 AP)
        if stats.get("maxHealth").is_none_or(|h| *h <= 0.0) {
            return out;
        }
        let same = items == self.items && level == self.level;
        if let (Some(g), true) = (self.gold, same) {
            // gold keeps coming in (a few per second), so a drop reads a bit under 750 per anvil
            let drop = g - gold;
            let n = (drop / PRICE).round();
            if n >= 1.0 && (n * PRICE - 50.0..=n * PRICE + 5.0).contains(&drop) {
                out.push(Seen::Bought(n as u32));
            } else if (ELIXIR - 50.0..=ELIXIR + 5.0).contains(&drop) {
                self.elixir = true;
            }
        }
        self.gold = Some(gold);
        if !same || self.base.is_none() {
            self.items = items;
            self.level = level;
            self.base = Some(stats);
            self.pending = None;
            return out;
        }
        let base = self.base.clone().unwrap_or_default();
        let d: BTreeMap<String, f64> = stats
            .iter()
            .filter_map(|(k, v)| {
                let x = v - base.get(k).copied().unwrap_or(*v);
                (x.abs() > 1e-6).then(|| (k.clone(), x))
            })
            .collect();
        if d.is_empty() {
            self.pending = None;
            return out;
        }
        if self.pending.as_ref() == Some(&stats) {
            // held two ticks: a lasting change
            if std::mem::take(&mut self.elixir) {
                // the elixir's buff, not a pick
                out.push(Seen::Elixir(elixir_kind(&d)));
            } else if open {
                if let Some(s) = name_jump(&d, &base) {
                    out.push(Seen::Took(s.key.clone(), d));
                }
            }
            self.base = Some(stats);
            self.pending = None;
        } else {
            self.pending = Some(stats);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(pairs: &[(&str, f64)]) -> BTreeMap<String, f64> {
        let mut m: BTreeMap<String, f64> = [
            ("abilityPower", 100.0),
            ("attackDamage", 80.0),
            ("maxHealth", 2000.0),
            ("armor", 60.0),
            ("magicResist", 50.0),
            ("moveSpeed", 400.0),
        ]
        .iter()
        .map(|(k, v)| (k.to_string(), *v))
        .collect();
        for (k, v) in pairs {
            m.insert(k.to_string(), *v);
        }
        m
    }

    #[test]
    fn table_loads_from_the_simulator() {
        assert_eq!(shards().len(), 34);
        assert!(shards().iter().any(|s| s.key == "shard_g_might"));
    }

    #[test]
    fn names_each_kind_of_jump() {
        let b = st(&[]);
        let d = |p: &[(&str, f64)]| p.iter().map(|(k, v)| (k.to_string(), *v)).collect::<BTreeMap<_, _>>();
        assert_eq!(name_jump(&d(&[("maxHealth", 375.0)]), &b).unwrap().key, "shard_g_hp");
        assert_eq!(name_jump(&d(&[("abilityPower", 25.0), ("attackDamage", 25.0)]), &b).unwrap().key, "shard_g_might");
        // Deathcap lifts a Gold AP shard to 67.5
        assert_eq!(name_jump(&d(&[("abilityPower", 67.5)]), &b).unwrap().key, "shard_g_ap");
        assert_eq!(name_jump(&d(&[("armor", 10.0), ("magicResist", 10.0)]), &b).unwrap().key, "shard_s_resist");
        assert_eq!(name_jump(&d(&[("moveSpeed", 72.0)]), &b).unwrap().key, "shard_p_ms");
        assert!(name_jump(&d(&[("abilityPower", 3.0)]), &b).is_none());
        // a Silver attack speed shard (11% bonus) at a 0.66 ratio; Irelia's passive stacks (0.23 to 0.44) are no shard
        assert_eq!(name_jump(&d(&[("attackSpeed", 0.073)]), &b).unwrap().key, "shard_s_as");
        assert!(name_jump(&d(&[("attackSpeed", 0.4245)]), &b).is_none());
    }

    #[test]
    fn an_empty_read_is_never_the_baseline() {
        let mut w = Watch::default();
        let items = vec![3089];
        let zero: BTreeMap<String, f64> = st(&[]).keys().map(|k| (k.clone(), 0.0)).collect();
        assert!(w.tick(500.0, items.clone(), 12, zero.clone(), true).is_empty());
        assert!(w.tick(502.0, items.clone(), 12, st(&[]), true).is_empty());
        assert!(w.tick(504.0, items.clone(), 12, st(&[]), true).is_empty());
        // an empty read between real ones changes nothing either
        assert!(w.tick(506.0, items.clone(), 12, zero, true).is_empty());
        assert!(w.tick(508.0, items, 12, st(&[]), true).is_empty());
    }

    #[test]
    fn shop_anvil_then_pick() {
        let mut w = Watch::default();
        let items = vec![3089, 3157];
        assert!(w.tick(2000.0, items.clone(), 16, st(&[]), true).is_empty());
        // bought: gold down 750 less two seconds of income, nothing else changed
        assert_eq!(w.tick(1256.0, items.clone(), 16, st(&[]), true), vec![Seen::Bought(1)]);
        // picked Gold AP: one tick pending, the next confirms
        assert!(w.tick(1260.0, items.clone(), 16, st(&[("abilityPower", 150.0)]), true).is_empty());
        let out = w.tick(1264.0, items.clone(), 16, st(&[("abilityPower", 150.0)]), true);
        assert!(matches!(&out[..], [Seen::Took(k, _)] if k == "shard_g_ap"));
        // and nothing more after
        assert!(w.tick(1268.0, items, 16, st(&[("abilityPower", 150.0)]), true).is_empty());
    }

    #[test]
    fn ignores_buffs_items_levels_and_closed_screens() {
        let mut w = Watch::default();
        let items = vec![3089];
        w.tick(500.0, items.clone(), 10, st(&[]), true);
        // a one-tick buff fades
        assert!(w.tick(504.0, items.clone(), 10, st(&[("abilityPower", 150.0)]), true).is_empty());
        assert!(w.tick(508.0, items.clone(), 10, st(&[]), true).is_empty());
        // an item bought: stats move with it, not a shard; gold drop not 750
        assert!(w.tick(100.0, vec![1052, 3089], 10, st(&[("abilityPower", 120.0)]), true).is_empty());
        assert!(w.tick(104.0, vec![1052, 3089], 10, st(&[("abilityPower", 120.0)]), true).is_empty());
        // a jump while no anvil screen can be up is not a shard
        w.tick(108.0, vec![1052, 3089], 10, st(&[("abilityPower", 170.0)]), false);
        assert!(w.tick(112.0, vec![1052, 3089], 10, st(&[("abilityPower", 170.0)]), false).is_empty());
        // an elixir (500 gold) while dead: Sorcery's 50 AP is not a Gold AP shard
        let mut w = Watch::default();
        w.tick(1000.0, items.clone(), 12, st(&[]), true);
        assert!(w.tick(503.0, items.clone(), 12, st(&[]), true).is_empty());
        assert!(w.tick(506.0, items.clone(), 12, st(&[("abilityPower", 150.0)]), true).is_empty());
        assert_eq!(
            w.tick(509.0, items.clone(), 12, st(&[("abilityPower", 150.0)]), true),
            vec![Seen::Elixir("sorcery")]
        );
        // three minutes later it runs out while dead: a drop is never a shard
        assert!(w.tick(900.0, items.clone(), 12, st(&[]), true).is_empty());
        assert!(w.tick(903.0, items.clone(), 12, st(&[]), true).is_empty());
        // Iron running out: health and tenacity fall, and a presence-only shard (tenacity) is not named
        let mut w = Watch::default();
        w.tick(900.0, items.clone(), 12, st(&[("tenacity", 25.0), ("maxHealth", 2300.0)]), true);
        assert!(w.tick(903.0, items.clone(), 12, st(&[("tenacity", 0.0)]), true).is_empty());
        assert!(w.tick(906.0, items.clone(), 12, st(&[("tenacity", 0.0)]), true).is_empty());
        // Wrath and Iron
        let mut w = Watch::default();
        w.tick(1000.0, items.clone(), 12, st(&[]), true);
        w.tick(502.0, items.clone(), 12, st(&[]), false);
        w.tick(504.0, items.clone(), 12, st(&[("attackDamage", 110.0), ("omnivamp", 0.12)]), false);
        assert_eq!(
            w.tick(506.0, items.clone(), 12, st(&[("attackDamage", 110.0), ("omnivamp", 0.12)]), false),
            vec![Seen::Elixir("wrath")]
        );
        let jump: BTreeMap<String, f64> = [("maxHealth".to_string(), 300.0)].into();
        assert_eq!(elixir_kind(&jump), "iron");
        // two anvils at once
        let mut w = Watch::default();
        w.tick(3000.0, items.clone(), 18, st(&[]), true);
        assert_eq!(w.tick(1504.0, items, 18, st(&[]), true), vec![Seen::Bought(2)]);
    }
}
