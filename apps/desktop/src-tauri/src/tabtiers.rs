//! Later augment rounds' rarity read off the Tab scoreboard by colour, without hovering (knownTiers, Nico 2026-12-27:
//! "game shows later round augment rarities by looking at enemy/ally augments on tab screen").
//!
//! Every player gets the same rarity in a round (96% of player-rounds in 370 recorded games; the rest are hacked
//! rerolls, Transmute, Pandora's Box and extra headliner screens), and a Tab row lists a player's augments in the order
//! picked, so the cells in slot k of every row show round k+1's rarity. Each cell's rarity shows in its colour: Silver
//! icons are drawn in grey-blue, Gold in tan, Prismatic in pink with a purple frame; the few full-art icons carry a tan
//! or purple frame. Pentakill puts the same headliner icon in every player's first slot, so rounds start one slot later.
//!
//! Learned and checked on the owner's Tab recordings (2,117 presses, 2026-11-23 to 12-27): a cell's colour agrees with
//! its round's on 96% of 42,468 icons (the game's own 96%); a round called from 5+ cells of which 80%+ agree matched
//! the game's end-of-game list in 4,342 of 4,349 calls (7 wrong, and the end-of-game list isn't always in pick order).
//! A lone fast player's icon was wrong 23% of the time (extra headliner screens put players ahead), hence the 5 cells.
//! research: project files research/tab-rarity-2026-12-27/.
// read only on Windows (augscan copies the screen there); the tests run everywhere
#![cfg_attr(not(windows), allow(dead_code))]

/// A round's rarity is called only when at least this many players show an icon in its slot,
pub const MIN_CELLS: u32 = 5;
/// and at least this share of them agree.
pub const AGREE: f64 = 0.8;

/// Silver, Gold, Prismatic, as the engine spells them.
pub const TIERS: [&str; 3] = ["silver", "gold", "prismatic"];

/// One side's strip of augment cells: BGRA pixels, as the screen copy gives them, of the area tooltip::tab_strips
/// names, `w` wide.
pub struct Strip<'a> {
    pub px: &'a [u8],
    pub w: usize,
    pub h: usize,
}

/// A cell's top-left corner and size in strip pixels (1920x1200 measures scaled by the window height): side panels
/// of 5 rows x 6 slots, the top line slots 0-2 and the bottom line 3-5.
fn cell_at(row: usize, slot: usize, s: f64) -> (usize, usize, usize) {
    let x = (10.0 + (slot % 3) as f64 * 33.3) * s;
    let y = (13.0 + row as f64 * 83.1 + if slot >= 3 { 36.0 } else { 0.0 }) * s;
    (x.round() as usize, y.round() as usize, (31.0 * s).round() as usize)
}

/// A cell's pixels as RGB rows, or None when the strip is too small for it.
fn cut(strip: &Strip, row: usize, slot: usize, s: f64) -> Option<(Vec<[i32; 3]>, usize)> {
    let (x0, y0, n) = cell_at(row, slot, s);
    if n < 12 || x0 + n > strip.w || y0 + n > strip.h || strip.px.len() < strip.w * strip.h * 4 {
        return None;
    }
    let mut out = Vec::with_capacity(n * n);
    for y in y0..y0 + n {
        for x in x0..x0 + n {
            let i = (y * strip.w + x) * 4;
            out.push([i32::from(strip.px[i + 2]), i32::from(strip.px[i + 1]), i32::from(strip.px[i])]);
        }
    }
    Some((out, n))
}

/// What a cell shows: None empty, Some(None) an icon of no clear rarity, Some(Some(k)) TIERS[k].
fn rarity(c: &[[i32; 3]], n: usize) -> Option<Option<usize>> {
    let at = |x: usize, y: usize| c[y * n + x];
    let mut ring = [0f64; 3];
    let mut rn = 0f64;
    let mut glyph = [0f64; 3];
    let (mut bright, mut inner) = (0f64, 0f64);
    for y in 0..n {
        for x in 0..n {
            let p = at(x, y);
            if x < 2 || y < 2 || x >= n - 2 || y >= n - 2 {
                for k in 0..3 {
                    ring[k] += f64::from(p[k]);
                }
                rn += 1.0;
            }
            if x >= 4 && y >= 4 && x < n - 4 && y < n - 4 {
                inner += 1.0;
                if p.iter().max().copied().unwrap_or(0) > 110 {
                    bright += 1.0;
                    for k in 0..3 {
                        glyph[k] += f64::from(p[k]);
                    }
                }
            }
        }
    }
    if inner == 0.0 || bright / inner < 0.01 {
        return None;
    }
    let [rr, rg, rb] = ring.map(|v| v / rn);
    let [gr, gg, gb] = glyph.map(|v| v / bright);
    // a full-art icon's frame first, then the glyph's own colour
    Some(if rb - rg > 15.0 && rr - rg > 8.0 {
        Some(2)
    } else if rr - rb > 15.0 && rr > 60.0 {
        Some(1)
    } else if gb - gg > 25.0 && gr - gg > 15.0 {
        Some(2)
    } else if gr - gb > 30.0 && gr > gg {
        Some(1)
    } else if gg >= gr - 3.0 && (gb - gg).abs() < 15.0 {
        Some(0)
    } else {
        None
    })
}

/// The bright pixels of a cell (where its icon is drawn).
fn mask(c: &[[i32; 3]]) -> Vec<bool> {
    c.iter().map(|p| p.iter().max().copied().unwrap_or(0) > 110).collect()
}

/// How unlike two icon masks are, 0 (same) to 100, allowing a pixel's shift either way (rows sit 83.1 px apart, so
/// rounding moves some a pixel).
fn unlike(a: &[bool], b: &[bool], n: usize) -> f64 {
    let mut best = 100.0f64;
    for dy in -1i32..=1 {
        for dx in -1i32..=1 {
            let (mut both, mut any) = (0u32, 0u32);
            for y in 0..n as i32 {
                for x in 0..n as i32 {
                    let (sy, sx) = ((y - dy).rem_euclid(n as i32), (x - dx).rem_euclid(n as i32));
                    let p = a[(sy * n as i32 + sx) as usize];
                    let q = b[(y * n as i32 + x) as usize];
                    both += u32::from(p && q);
                    any += u32::from(p || q);
                }
            }
            best = best.min(100.0 * (1.0 - f64::from(both) / f64::from(any.max(1))));
        }
    }
    best
}

/// Each augment round's rarity (index 0 = the first regular round), "" where Tab doesn't tell it surely, from both
/// sides' strips of one Tab press. `gh` is the game window's height.
pub fn rounds(strips: &[Strip], gh: i32) -> [&'static str; 4] {
    let s = f64::from(gh) / 1200.0;
    // per slot: icons of each rarity, and icons of none
    let mut cols = [[0u32; 4]; 6];
    let mut firsts: Vec<(Vec<bool>, usize)> = Vec::new();
    for strip in strips {
        for row in 0..5 {
            for (slot, col) in cols.iter_mut().enumerate() {
                let Some((c, n)) = cut(strip, row, slot, s) else { continue };
                let Some(r) = rarity(&c, n) else { continue };
                col[r.unwrap_or(3)] += 1;
                if slot == 0 {
                    firsts.push((mask(&c), n));
                }
            }
        }
    }
    // Pentakill: one icon in everyone's first slot
    let marker = firsts.len() >= 3 && {
        let (m0, n) = &firsts[0];
        let mut d: Vec<f64> = firsts[1..].iter().filter(|(_, k)| k == n).map(|(m, _)| unlike(m0, m, *n)).collect();
        d.sort_by(f64::total_cmp);
        !d.is_empty() && d[d.len() / 2] < 25.0
    };
    let from = usize::from(marker);
    let mut out = [""; 4];
    for (k, o) in out.iter_mut().enumerate() {
        let c = cols[from + k];
        let total: u32 = c.iter().sum();
        let (best, n) = (0..3).map(|t| (t, c[t])).max_by_key(|&(_, n)| n).unwrap_or((0, 0));
        if total >= MIN_CELLS && f64::from(n) >= AGREE * f64::from(total) {
            *o = TIERS[best];
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A strip at 1920x1200 with the given cell colours painted: (row, slot, icon colour, frame colour).
    fn strip(cells: &[(usize, usize, [u8; 3], [u8; 3])]) -> Vec<u8> {
        let (w, h) = (120usize, 430usize);
        let mut px = vec![0u8; w * h * 4];
        for p in px.chunks_mut(4) {
            p.copy_from_slice(&[30, 26, 17, 255]);
        }
        for &(row, slot, icon, frame) in cells {
            let (x0, y0, n) = cell_at(row, slot, 1.0);
            for y in y0..y0 + n {
                for x in x0..x0 + n {
                    let (lx, ly) = (x - x0, y - y0);
                    let edge = lx < 2 || ly < 2 || lx >= n - 2 || ly >= n - 2;
                    // a plus-shaped glyph, unlike for each row so no headliner icon is seen
                    let glyph =
                        (lx.abs_diff(n / 2) < 2 + row && ly > 6 && ly < n - 6) || (ly.abs_diff(n / 2) < 2 && lx > 6);
                    let c = if edge {
                        frame
                    } else if glyph {
                        icon
                    } else {
                        [17, 26, 30]
                    };
                    let i = (y * w + x) * 4;
                    px[i..i + 4].copy_from_slice(&[c[2], c[1], c[0], 255]);
                }
            }
        }
        px
    }

    const SILVER: [u8; 3] = [153, 174, 179];
    const GOLD: [u8; 3] = [206, 178, 147];
    const PRISMATIC: [u8; 3] = [215, 174, 229];
    const DARK: [u8; 3] = [17, 26, 31];

    #[test]
    fn calls_a_round_when_most_players_agree() {
        // round 1 gold for all 5 rows on the left and 1 on the right; round 2 prismatic on 5; round 3 silver on only 2
        let mut left = Vec::new();
        for row in 0..5 {
            left.push((row, 0, GOLD, DARK));
            left.push((row, 1, PRISMATIC, [74, 39, 93]));
        }
        left.push((0, 2, SILVER, DARK));
        left.push((1, 2, SILVER, DARK));
        let right = strip(&[(0, 0, GOLD, DARK)]);
        let left = strip(&left);
        let strips = [Strip { px: &left, w: 120, h: 430 }, Strip { px: &right, w: 120, h: 430 }];
        assert_eq!(rounds(&strips, 1200), ["gold", "prismatic", "", ""]);
    }

    #[test]
    fn leaves_a_split_round_unknown() {
        let mut cells = Vec::new();
        for row in 0..5 {
            cells.push((row, 0, if row < 3 { GOLD } else { SILVER }, DARK));
        }
        let px = strip(&cells);
        assert_eq!(rounds(&[Strip { px: &px, w: 120, h: 430 }], 1200), [""; 4]);
    }

    #[test]
    fn empty_cells_count_for_nothing() {
        let px = strip(&[]);
        assert_eq!(rounds(&[Strip { px: &px, w: 120, h: 430 }], 1200), [""; 4]);
        // a strip too small for the cells is skipped, not read out of bounds
        assert_eq!(rounds(&[Strip { px: &px[..400], w: 10, h: 10 }], 1200), [""; 4]);
    }
}
