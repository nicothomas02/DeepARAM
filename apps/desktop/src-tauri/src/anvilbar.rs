//! Stat Anvils queued for the next death, read off the HUD's buff bar (Nico 2026-12-05: "Anvil tracking can also
//! use champion bar that shows statuses to see how many anvils are queued for next death").
//!
//! With True Damage, takedowns and turrets drop anvils; each one picked up adds to a green anvil buff above the
//! ability bar, its count in the icon's bottom right, and they are all offered when the shop opens after a death.
//! Measured on NicoPC captures (offers/, 3 True Damage games, 1920x1200): the icon is 34 px square at x 750, y 988
//! or y 930 (the bar moves up while level-up arrows show); its top-left two thirds, shrunk to 12x12, matched against
//! `anvil_icon.json` (taken from one capture) scores 0.90 to 1.00 on all 46 frames that show it and at most 0.75 on
//! the other 623 frames (the count is left out, it changes). The count is read with Windows' text recognition
//! from the digits alone, white on a black field, four times enlarged.

// the screen copy is Windows only (augscan.rs); the matching is tested everywhere
#![cfg_attr(not(windows), allow(dead_code))]

use std::sync::OnceLock;

/// The icon's side at 1920 pixels wide.
const ICON: f64 = 34.0;
const N: usize = 12;
/// A match this good is the anvil icon (seen: 0.90 and up; anything else: 0.75 and down).
const FOUND: f32 = 0.85;

/// What the buff bar showed.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Bar {
    /// the anvil icon is up
    pub seen: bool,
    /// its count, when the digits could be read
    pub count: Option<u32>,
    /// what the recognizer read, for the log
    pub text: String,
}

fn template() -> &'static [f32] {
    static T: OnceLock<Vec<f32>> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str(include_str!("anvil_icon.json")).unwrap_or_default())
}

/// Window pixels per compared cell: the matched part (top-left 2/3 of the icon) spans N cells.
pub fn cell(gw: i32) -> f64 {
    ICON * 2.0 / 3.0 * f64::from(gw) / 1920.0 / N as f64
}

/// (left, top, width, height) in window pixels of the strip the buff bar sits in.
pub fn strip_area(gw: i32, gh: i32) -> (i32, i32, i32, i32) {
    let (w, h) = (f64::from(gw), f64::from(gh));
    ((0.30 * w) as i32, (0.72 * h) as i32, (0.32 * w) as i32, (0.18 * h) as i32)
}

/// The best place for the icon in a strip copied at one pixel per cell (top-down BGRA): (score, x, y) in cells.
pub fn find(bgra: &[u8], w: usize, h: usize) -> Option<(f32, usize, usize)> {
    let t = template();
    if w < N || h < N || bgra.len() < w * h * 4 || t.len() != N * N * 3 {
        return None;
    }
    let mut best = (f32::MIN, 0, 0);
    let mut v = vec![0f32; N * N * 3];
    for y in 0..=h - N {
        for x in 0..=w - N {
            for j in 0..N {
                for i in 0..N {
                    let p = ((y + j) * w + x + i) * 4;
                    let q = (j * N + i) * 3;
                    // the template is RGB
                    v[q] = f32::from(bgra[p + 2]);
                    v[q + 1] = f32::from(bgra[p + 1]);
                    v[q + 2] = f32::from(bgra[p]);
                }
            }
            let m = v.iter().sum::<f32>() / v.len() as f32;
            let (mut dot, mut n) = (0f32, 0f32);
            for (a, b) in v.iter().zip(t) {
                dot += (a - m) * b;
                n += (a - m) * (a - m);
            }
            let s = if n > 0.0 { dot / n.sqrt() } else { 0.0 };
            if s > best.0 {
                best = (s, x, y);
            }
        }
    }
    (best.0 >= FOUND).then_some(best)
}

/// (left, top, width, height) in window pixels of the count's digits, from the icon's top-left corner.
pub fn digit_box(gw: i32, left: i32, top: i32) -> (i32, i32, i32, i32) {
    let s = f64::from(gw) / 1920.0;
    let px = |v: f64| (v * s).round() as i32;
    (left + px(10.0), top + px(17.0), px(28.0).max(4), px(23.0).max(4))
}

/// The digits as black on white with a margin (what the recognizer reads best): a pixel is ink when it is grey or
/// white and near the brightest grey in the box, so a dimmed screen (the card screen darkens the game) works too.
pub fn ink(bgra: &[u8], w: usize, h: usize) -> (Vec<u8>, usize, usize) {
    const PAD: usize = 16;
    let (ow, oh) = (w + 2 * PAD, h + 2 * PAD);
    let mut out = vec![255u8; ow * oh * 4];
    let px = |k: usize| {
        let p = &bgra[k * 4..k * 4 + 3];
        (p.iter().copied().min().unwrap_or(0), p.iter().copied().max().unwrap_or(0))
    };
    let top = (0..w * h).map(|k| px(k).0).max().unwrap_or(0);
    for y in 0..h {
        for x in 0..w {
            let (lo, hi) = px(y * w + x);
            let grey = f32::from(hi - lo) < 0.3 * f32::from(hi) + 8.0;
            if top > 40 && f32::from(lo) >= 0.7 * f32::from(top) && grey {
                let o = ((y + PAD) * ow + x + PAD) * 4;
                out[o..o + 3].copy_from_slice(&[0, 0, 0]);
            }
        }
    }
    (out, ow, oh)
}

/// The count from what the recognizer read ("7", "12"; a lone 1 often reads as l, I or |).
pub fn count_from(text: &str) -> Option<u32> {
    let s: String = text
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            'l' | 'I' | '|' | 'i' | '!' => '1',
            'O' | 'o' | 'D' => '0',
            'S' | 's' => '5',
            'Z' | 'z' => '2',
            'B' => '8',
            c => c,
        })
        .collect();
    (!s.is_empty() && s.len() <= 2 && s.chars().all(|c| c.is_ascii_digit())).then(|| s.parse().ok()).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A strip of noise with the icon's matched part drawn at (x, y) cells, as BGRA.
    fn strip(w: usize, h: usize, at: Option<(usize, usize)>, dim: f32) -> Vec<u8> {
        let mut seed = 7u32;
        let mut px: Vec<u8> = (0..w * h * 4)
            .map(|_| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
                ((seed >> 16) % 90) as u8
            })
            .collect();
        if let Some((x0, y0)) = at {
            let t = template();
            for j in 0..N {
                for i in 0..N {
                    let p = ((y0 + j) * w + x0 + i) * 4;
                    let q = (j * N + i) * 3;
                    let v = |k: usize| ((t[q + k] * 900.0 + 110.0) * dim).clamp(0.0, 255.0) as u8;
                    px[p] = v(2);
                    px[p + 1] = v(1);
                    px[p + 2] = v(0);
                }
            }
        }
        px
    }

    #[test]
    fn template_loads() {
        assert_eq!(template().len(), N * N * 3);
    }

    #[test]
    fn finds_the_icon_bright_or_dimmed_and_nothing_else() {
        let (w, h) = (325, 114);
        for dim in [1.0, 0.4] {
            let px = strip(w, h, Some((120, 60)), dim);
            let (s, x, y) = find(&px, w, h).expect("found");
            assert!(s > 0.95, "{s}");
            assert_eq!((x, y), (120, 60));
        }
        assert!(find(&strip(w, h, None, 1.0), w, h).is_none());
    }

    #[test]
    fn areas_scale_with_the_window() {
        assert_eq!(strip_area(1920, 1200), (576, 864, 614, 216));
        assert!((cell(1920) - 34.0 * 2.0 / 3.0 / 12.0).abs() < 1e-9);
        assert_eq!(digit_box(1920, 750, 988), (760, 1005, 28, 23));
        assert_eq!(digit_box(3840, 1500, 1976), (1520, 2010, 56, 46));
    }

    #[test]
    fn inks_white_digits_on_a_dimmed_icon() {
        // a 3x3 box: one dim-white pixel (the digit) among green ones (the icon art), screen dimmed to about 45%
        let mut px = vec![0u8; 9 * 4];
        for k in 0..9 {
            px[k * 4..k * 4 + 4].copy_from_slice(&[15, 80, 20, 255]);
        }
        px[4 * 4..4 * 4 + 4].copy_from_slice(&[110, 111, 112, 255]);
        let (out, ow, _) = ink(&px, 3, 3);
        let at = |x: usize, y: usize| out[((y + 16) * ow + x + 16) * 4];
        assert_eq!(at(1, 1), 0);
        assert_eq!(at(0, 0), 255);
        assert_eq!(out[0], 255);
    }

    #[test]
    fn reads_counts() {
        assert_eq!(count_from("7"), Some(7));
        assert_eq!(count_from(" 12 "), Some(12));
        assert_eq!(count_from("l"), Some(1));
        assert_eq!(count_from("S"), Some(5));
        assert_eq!(count_from(""), None);
        assert_eq!(count_from("Y7"), None);
        assert_eq!(count_from("123"), None);
    }
}
