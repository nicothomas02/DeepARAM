//! Enemy augments off the Tab scoreboard, for the engine (game.enemies[i].augments): Big Brain or Escape Plan light
//! Serpent's Fang, Still Here, Vampirism, Goredrink and the like light anti-heal. Live Client Data has no augments.
//!
//! The owner app already reads an augment's tooltip while Tab is held (tooltip.rs, ingame.rs read_tip) and knows the
//! scoreboard cell under the pointer: the side (0 left, 1 right), the row and the slot. Until 2026-12-13 those reads
//! went only to the log, so the engine never saw an enemy's augment (Nico's Ahri game: Still Here on an enemy's Tab
//! row, no anti-heal). They are kept here per cell and handed to the companion with the enemies.
//!
//! Checked on the owner's 63 archived games with tooltip reads on the scoreboard (DeepARAM-PC archive/owner-app, 490
//! reads naming an augment someone in the lobby held): the left side is always ORDER (team 100) and the right CHAOS,
//! whichever team the player is on (489 of 490); the row is the player's place in their team, as in the match data
//! and Live Client Data's allPlayers, in 387 of 490 reads. The other reads sit a row off (the pointer moved on before
//! it was asked where it was; read_tip now keeps a cell only when the pointer stayed on it), and an augment read on
//! more than one row of a side goes to the row it was read on most. With this rule on those logs, 436 of the 439
//! augments put on a side were that team's and 337 sat on the right player.

use serde_json::{json, Value};

use crate::tooltip::Cell;

/// Rows on one side of the scoreboard.
pub const ROWS: usize = 5;

/// Every augment tooltip read on a scoreboard cell this game.
#[derive(Debug, Default, Clone)]
pub struct Board {
    /// (side, row, augment, reads, order of its first read)
    seen: Vec<(u8, u8, i64, u32, usize)>,
    /// (slot, augment) for every read, both sides: a row shows a player's augments in the order picked, so the slot is
    /// the round, and every player gets the same rarity in a round (knownTiers, Nico 2026-12-27).
    slots: Vec<(u8, i64)>,
}

impl Board {
    /// A tooltip naming `id` read with the pointer on `cell`.
    pub fn saw(&mut self, cell: Cell, id: i64) {
        let (side, row, _) = cell;
        if side > 1 || usize::from(row) >= ROWS {
            return;
        }
        let slot = cell.2;
        if !self.slots.contains(&(slot, id)) {
            self.slots.push((slot, id));
        }
        let order = self.seen.len();
        match self.seen.iter_mut().find(|s| (s.0, s.1, s.2) == (side, row, id)) {
            Some(s) => s.3 += 1,
            None => self.seen.push((side, row, id, 1, order)),
        }
    }

    /// The augments on one side, row by row, in the order first read. An augment read on several rows of the side
    /// stays on the row read most (the first read breaks a tie), and on any other row read at least twice (two
    /// players can hold the same augment).
    pub fn rows(&self, side: u8) -> [Vec<i64>; ROWS] {
        let mut out: [Vec<i64>; ROWS] = Default::default();
        let mut on: Vec<&(u8, u8, i64, u32, usize)> = self.seen.iter().filter(|s| s.0 == side).collect();
        on.sort_by_key(|s| s.4);
        for s in &on {
            let best = on.iter().filter(|o| o.2 == s.2).max_by(|a, b| a.3.cmp(&b.3).then(b.4.cmp(&a.4)));
            let keep = best.is_some_and(|b| b.1 == s.1) || s.3 >= 2;
            let row = &mut out[usize::from(s.1)];
            if keep && !row.contains(&s.2) {
                row.push(s.2);
            }
        }
        out
    }
}

impl Board {
    /// Every augment read with the slot it sat in ([slot, id]), any player: the companion turns them into the rarity of
    /// each round (engine roundTiers).
    pub fn slots(&self) -> Vec<[i64; 2]> {
        self.slots.iter().map(|&(s, id)| [i64::from(s), id]).collect()
    }
}

/// The scoreboard side of the enemy team, from the player's own team in Live Client Data ("ORDER" plays left).
pub fn enemy_side(my_team: &str) -> Option<u8> {
    match my_team {
        "ORDER" => Some(1),
        "CHAOS" => Some(0),
        _ => None,
    }
}

/// Puts each row's augments on the enemy in that place (enemies in Live Client Data order, as companion.rs lists
/// them). Enemies with none read keep no "augments" key, as before.
pub fn attach(enemies: &mut [Value], rows: &[Vec<i64>; ROWS]) {
    for (e, r) in enemies.iter_mut().zip(rows) {
        if !r.is_empty() && e.is_object() {
            e["augments"] = json!(r);
        }
    }
}

/// A `cell` as the logs write it ([side, row, slot]).
pub fn cell_of(v: &Value) -> Option<Cell> {
    let a = v.as_array()?;
    let n = |k: usize| a.get(k)?.as_u64().and_then(|x| u8::try_from(x).ok());
    Some((n(0)?, n(1)?, n(2)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slots_keep_each_read_once_from_both_sides() {
        let mut b = Board::default();
        b.saw((1, 2, 3), 1300);
        b.saw((1, 2, 3), 1300);
        b.saw((0, 1, 2), 1205);
        assert_eq!(b.slots(), vec![[3, 1300], [2, 1205]]);
    }

    #[test]
    fn a_read_goes_to_that_row_of_that_side() {
        let mut b = Board::default();
        // Still Here (1300 for the test) hovered on the right side's third row, a teammate's augment on the left
        b.saw((1, 2, 0), 1300);
        b.saw((0, 1, 1), 1205);
        let right = b.rows(1);
        assert_eq!(right[2], vec![1300]);
        assert!(right.iter().enumerate().all(|(i, r)| i == 2 || r.is_empty()));
        assert_eq!(b.rows(0)[1], vec![1205]);
    }

    #[test]
    fn a_read_a_row_off_goes_to_the_row_read_most() {
        let mut b = Board::default();
        b.saw((0, 3, 0), 2133);
        b.saw((0, 3, 0), 2133);
        // the pointer moved on to the row below before it was asked where it was
        b.saw((0, 4, 0), 2133);
        let rows = b.rows(0);
        assert_eq!(rows[3], vec![2133]);
        assert!(rows[4].is_empty());
        // a tie keeps the first row read
        let mut b = Board::default();
        b.saw((1, 1, 0), 3094);
        b.saw((1, 2, 0), 3094);
        assert_eq!(b.rows(1)[1], vec![3094]);
        assert!(b.rows(1)[2].is_empty());
    }

    #[test]
    fn two_players_with_one_augment_both_keep_it() {
        let mut b = Board::default();
        for _ in 0..3 {
            b.saw((1, 0, 0), 1195);
        }
        b.saw((1, 4, 2), 1195);
        b.saw((1, 4, 2), 1195);
        let rows = b.rows(1);
        assert_eq!(rows[0], vec![1195]);
        assert_eq!(rows[4], vec![1195]);
    }

    #[test]
    fn augments_keep_the_order_first_read_and_bad_cells_are_dropped() {
        let mut b = Board::default();
        b.saw((1, 0, 2), 1053);
        b.saw((1, 0, 0), 2083);
        b.saw((1, 0, 0), 1053);
        b.saw((2, 0, 0), 9);
        b.saw((1, 5, 0), 9);
        assert_eq!(b.rows(1)[0], vec![1053, 2083]);
        assert!(b.rows(0).iter().all(Vec::is_empty));
    }

    #[test]
    fn the_enemy_side_follows_the_players_team() {
        assert_eq!(enemy_side("ORDER"), Some(1));
        assert_eq!(enemy_side("CHAOS"), Some(0));
        assert_eq!(enemy_side(""), None);
    }

    #[test]
    fn enemies_get_their_rows_augments_as_ids() {
        let mut b = Board::default();
        b.saw((0, 1, 0), 1300);
        b.saw((0, 1, 1), 1011);
        b.saw((1, 1, 0), 4444); // a teammate's: not on an enemy
        let mut enemies: Vec<Value> =
            (0..5).map(|i| json!({"champ": format!("C{i}"), "items": [], "level": 9})).collect();
        attach(&mut enemies, &b.rows(enemy_side("CHAOS").unwrap()));
        assert_eq!(enemies[1]["augments"], json!([1300, 1011]));
        assert!(enemies.iter().enumerate().all(|(i, e)| i == 1 || e.get("augments").is_none()));
        // fewer enemies than rows (a leaver's row read): nothing out of range
        let mut two = enemies[..2].to_vec();
        attach(&mut two, &b.rows(0));
        assert_eq!(two[1]["augments"], json!([1300, 1011]));
    }

    #[test]
    fn cells_read_back_from_the_log() {
        assert_eq!(cell_of(&json!([1, 4, 2])), Some((1, 4, 2)));
        assert_eq!(cell_of(&Value::Null), None);
        assert_eq!(cell_of(&json!([1, 400, 2])), None);
    }
}
