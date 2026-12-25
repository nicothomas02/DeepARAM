//! Augment tooltips, read while the player looks at them (Nico 2026-12-05: "tooltips on augments when possible
//! (often check on death timer)").
//!
//! Hovering an augment, your own on the HUD or anyone's on the Tab scoreboard, opens a box with its name, its text
//! and, for many augments, running totals such as "Damage Dealt: 3455" (NicoPC capture, 1920x1200: Dive Bomber's box
//! at x 595-1325, y 748-960, the title right of its icon, the text below starting left of the title). The app reads
//! those lines off the screen while the player is dead or holds Tab, names the augment from its title and keeps the
//! totals; with the pointer on a scoreboard cell it also knows whose augment it is, which labels that cell's icon.

use crate::augscan::{best_name, norm, Line};

/// A Tab scoreboard cell: side (0 left, 1 right), row 0-4, slot 0-5.
pub type Cell = (u8, u8, u8);

/// A tooltip read and the scoreboard cell under the pointer, if any.
pub type Read = (Tip, Option<Cell>);

/// What one tooltip showed.
#[derive(Debug, Clone, PartialEq)]
pub struct Tip {
    pub id: i64,
    /// running totals, in the order shown ("Damage Dealt", 3455.0)
    pub stats: Vec<(String, f64)>,
}

/// (left, top, width, height) in window pixels of where a tooltip can be: most of the window but the minimap corner
/// and the top bar.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn area(gw: i32, gh: i32) -> (i32, i32, i32, i32) {
    (gw * 5 / 100, gh * 25 / 100, gw * 90 / 100, gh * 68 / 100)
}

/// "Damage Dealt: 3,455" or "Bonus Health: 12.5%" as (label, value).
pub fn stat(text: &str) -> Option<(String, f64)> {
    let (label, value) = text.rsplit_once(':')?;
    let label = label.trim();
    let letters = label.chars().filter(|c| c.is_alphabetic()).count();
    if letters < 3 || label.len() > 40 || !label.chars().all(|c| c.is_alphabetic() || " '-()".contains(c)) {
        return None;
    }
    let v: String = value
        .trim()
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == ',' || *c == '.')
        .filter(|c| *c != ',')
        .collect();
    Some((label.to_string(), v.parse().ok()?))
}

/// A total told in a sentence instead of a "label: value" line, as (what is counted, how many): "You have gained 85
/// AP." (Phenomenal Evil), "You currently have 7 stacks, granting you:" (Shrink Engine), "Your 12 Teeth collection
/// currently gives you" (Tooth Fairy). The owner archive holds 80 reads of these three with no total kept.
pub fn told(text: &str) -> Option<(String, f64)> {
    let rest = ["You have gained ", "You currently have ", "Your "].iter().find_map(|p| text.trim().strip_prefix(p))?;
    let mut words = rest.split_whitespace();
    let value = words.next()?.replace(',', "");
    let label = words.next()?.trim_end_matches(|c: char| !c.is_alphabetic());
    if !value.starts_with(|c: char| c.is_ascii_digit()) || label.is_empty() || !label.chars().all(char::is_alphabetic) {
        return None;
    }
    Some((label.to_string(), value.parse().ok()?))
}

/// The tooltip among the lines read in `area`: one augment title, its text just below it, and any totals under that.
/// Nothing when no title or more than one is found (an offer screen shows three).
pub fn parse(lines: &[Line], names: &[(i64, String)], gh: i32) -> Option<Tip> {
    let s = f64::from(gh) / 1200.0;
    let titles: Vec<(&Line, i64)> = lines.iter().filter_map(|l| Some((l, best_name(&norm(&l.text), names)?))).collect();
    let (title, id) = match titles.as_slice() {
        [one] => *one,
        _ => return None,
    };
    let below = |l: &&Line, depth: f64| {
        l.y > title.y + title.h * 0.5
            && l.y < title.y + depth * s
            && l.x > title.x - 150.0 * s
            && l.x < title.x + 700.0 * s
    };
    // the description starts left of the title (under the icon) and is a sentence, not a name. Clearly left: an item's
    // tooltip has its passive's name on a line of its own, level with the text under it, and some passives share an
    // augment's name (Lord Dominik's and Perplexity's Giant Slayer, Heartsteel's Goliath, Echoes of Helia's Soul
    // Siphon, Darksteel Talons' Gash). Those read as the augment: 21 of the 66 tooltip reads in the owner archive
    // naming an augment nobody in the game held, and Giant Slayer sat on enemy Karma's scoreboard row for 4 minutes
    // (5703264180). An augment's text starts an icon's width left of its title (77 px at 1200 high).
    let described = lines.iter().any(|l| below(&l, 140.0) && l.x < title.x - 40.0 * s && l.text.len() >= 20);
    if !described {
        return None;
    }
    let stats =
        lines.iter().filter(|l| below(l, 420.0)).filter_map(|l| stat(&l.text).or_else(|| told(&l.text))).collect();
    Some(Tip { id, stats })
}

/// The Tab scoreboard cell at a window point, as (side 0 left / 1 right, row 0-4, slot 0-5: top line then bottom),
/// measured at 1920x1200 (cells 30 px, rows 83.1 apart, the second line 36 below) and scaled by height about the
/// centre.
pub fn tab_cell(gw: i32, gh: i32, x: i32, y: i32) -> Option<Cell> {
    const SIDES: [f64; 2] = [211.0, 1612.0];
    let s = f64::from(gh) / 1200.0;
    let (x, y) = ((f64::from(x) - f64::from(gw) / 2.0) / s + 960.0, f64::from(y) / s);
    for (side, x0) in SIDES.iter().enumerate() {
        for row in 0..5u8 {
            for slot in 0..6u8 {
                let cx = x0 + f64::from(slot % 3) * 33.3;
                let cy = 353.0 + f64::from(row) * 83.1 + if slot >= 3 { 36.0 } else { 0.0 };
                if (cx..cx + 30.0).contains(&x) && (cy..cy + 30.0).contains(&y) {
                    return Some((side as u8, row, slot));
                }
            }
        }
    }
    None
}

/// (left, top, width, height) in window pixels of each side's augment cells on the Tab scoreboard, with a margin:
/// what the owner recording keeps of a Tab press, to learn the icons from (each cell's label comes from the game's
/// end-of-game list, or from a tooltip read with the pointer on it).
pub fn tab_strips(gw: i32, gh: i32) -> [(i32, i32, i32, i32); 2] {
    let s = f64::from(gh) / 1200.0;
    let at = |x0: f64| {
        let l = f64::from(gw) / 2.0 + (x0 - 10.0 - 960.0) * s;
        (l.round() as i32, (340.0 * s).round() as i32, (120.0 * s).round() as i32, (430.0 * s).round() as i32)
    };
    [at(211.0), at(1612.0)]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, x: f64, y: f64) -> Line {
        Line { text: text.into(), x, y, w: 10.0 * text.len() as f64, h: 22.0 }
    }

    fn names() -> Vec<(i64, String)> {
        vec![(1, norm("Dive Bomber")), (2, norm("Big Brain")), (3, norm("Tank Engine"))]
    }

    /// Dive Bomber's box from the NicoPC capture, with scoreboard text around it.
    fn dive_bomber() -> Vec<Line> {
        vec![
            line("Sleep n Food", 690.0, 690.0),
            line("5/10/18", 610.0, 690.0),
            line("Dive Bomber", 683.0, 765.0),
            line("Explodes when you die, dealing 20% of the target's max Health as true damage to", 606.0, 848.0),
            line("nearby enemies.", 606.0, 878.0),
            line("Damage Dealt: 3455", 606.0, 928.0),
            line("You cannot cast that right now!", 835.0, 990.0),
        ]
    }

    #[test]
    fn reads_the_title_and_totals() {
        let tip = parse(&dive_bomber(), &names(), 1200).expect("a tooltip");
        assert_eq!(tip, Tip { id: 1, stats: vec![("Damage Dealt".into(), 3455.0)] });
    }

    #[test]
    fn a_title_without_text_is_not_a_tooltip() {
        let lines = vec![line("Dive Bomber", 683.0, 765.0), line("13/7/23", 640.0, 690.0)];
        assert!(parse(&lines, &names(), 1200).is_none());
    }

    #[test]
    fn an_item_passive_named_like_an_augment_is_not_a_tooltip() {
        // Lord Dominik's Regards: its passive's name on its own line, level with the text under it
        let names = vec![(1195, norm("Giant Slayer"))];
        let lines = vec![
            line("Lord Dominik's Regards", 683.0, 700.0),
            line("Giant Slayer", 606.0, 765.0),
            line("Deal bonus physical damage against enemies with more maximum Health than you.", 606.0, 795.0),
        ];
        assert!(parse(&lines, &names, 1200).is_none());
    }

    #[test]
    fn an_offer_screen_is_not_a_tooltip() {
        let mut lines = dive_bomber();
        lines.push(line("Big Brain", 1100.0, 765.0));
        assert!(parse(&lines, &names(), 1200).is_none());
    }

    #[test]
    fn totals_far_below_or_aside_are_left_out() {
        let mut lines = dive_bomber();
        lines.push(line("Gold: 1200", 1500.0, 900.0));
        lines.push(line("Kills: 4", 606.0, 1300.0));
        let tip = parse(&lines, &names(), 1200).unwrap();
        assert_eq!(tip.stats.len(), 1);
    }

    #[test]
    fn reads_stat_lines() {
        assert_eq!(stat("Damage Dealt: 3,455"), Some(("Damage Dealt".into(), 3455.0)));
        assert_eq!(stat("Bonus Health: 12.5%"), Some(("Bonus Health".into(), 12.5)));
        assert_eq!(stat("Stacks: 0"), Some(("Stacks".into(), 0.0)));
        assert_eq!(stat("Explodes when you die: soon"), None);
        assert_eq!(stat("12:30"), None);
        assert_eq!(stat("No colon 12"), None);
    }

    #[test]
    fn reads_totals_told_in_a_sentence() {
        assert_eq!(told("You have gained 85 AP. Veigar would be proud!"), Some(("AP".into(), 85.0)));
        assert_eq!(told("You currently have 7 stacks, granting you:"), Some(("stacks".into(), 7.0)));
        assert_eq!(told("Your 12 Teeth collection currently gives you 12"), Some(("Teeth".into(), 12.0)));
        assert_eq!(told("Your next 3 Attacks deal more damage"), None);
        assert_eq!(told("Your abilities deal 12 damage"), None);
        assert_eq!(told("Gain 30 AP"), None);
    }

    #[test]
    fn a_tooltip_keeps_its_told_total() {
        let names = vec![(1373, norm("Shrink Engine"))];
        let lines = vec![
            line("Shrink Engine", 683.0, 765.0),
            line("Takedowns make you smaller and grant you a stack.", 606.0, 848.0),
            line("You currently have 7 stacks, granting you:", 606.0, 898.0),
        ];
        let tip = parse(&lines, &names, 1200).expect("a tooltip");
        assert_eq!(tip.stats, vec![("stacks".to_string(), 7.0)]);
    }

    #[test]
    fn finds_scoreboard_cells() {
        assert_eq!(tab_cell(1920, 1200, 215, 360), Some((0, 0, 0)));
        assert_eq!(tab_cell(1920, 1200, 280, 353 + 83 + 40), Some((0, 1, 5)));
        assert_eq!(tab_cell(1920, 1200, 1650, 353 + 4 * 83 + 10), Some((1, 4, 1)));
        assert_eq!(tab_cell(1920, 1200, 960, 600), None);
        // a 2560x1440 window: 1.2 times larger, centred
        assert_eq!(tab_cell(2560, 1440, 1280 + ((215.0 - 960.0) * 1.2) as i32, 432), Some((0, 0, 0)));
    }

    #[test]
    fn strips_hold_every_cell() {
        for (gw, gh) in [(1920, 1200), (2560, 1440), (1920, 1080)] {
            for (side, (l, t, w, h)) in tab_strips(gw, gh).into_iter().enumerate() {
                for row in 0..5 {
                    for slot in [0, 2, 3, 5] {
                        let s = f64::from(gh) / 1200.0;
                        let x0 = [211.0, 1612.0][side] + f64::from(slot % 3) * 33.3;
                        let y0 = 353.0 + f64::from(row) * 83.1 + if slot >= 3 { 36.0 } else { 0.0 };
                        let (cx, cy) = (f64::from(gw) / 2.0 + (x0 + 15.0 - 960.0) * s, (y0 + 15.0) * s);
                        let (cx, cy) = (cx as i32, cy as i32);
                        assert!(cx > l && cx < l + w && cy > t && cy < t + h, "{gw}x{gh} {side} {row} {slot}");
                        assert_eq!(tab_cell(gw, gh, cx, cy), Some((side as u8, row, slot)));
                    }
                }
            }
        }
    }
}
