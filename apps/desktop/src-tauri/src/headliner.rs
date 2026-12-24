//! Which Mayhem headliner this game has, found by the app itself (Nico 2026-11-24 and 2026-11-28: no input in game).
//!
//! The match data has no headliner field (RC probe 2026-11-24, DeepARAM-PC research/headliner-probe), so the app
//! reads what the headliner shows, strongest signal first. A port of the old PC app's live-window/headliner.py:
//!   1. the start-of-game announcement: a text line that is just the headliner's name (the card area's reads in the
//!      first 90 s, and the HUD strip);
//!   2. the headliner's own HUD panel, top right the whole game (NicoPC 2026-11-28): K/DA "COLLECT ALL CARDS",
//!      Arcade "COLLECT COINS BY GETTING TAKEDOWNS"; the announcement's title sits top left ("Bit Rush Riven");
//!   3. Pentakill's own cards on offer (HEAVY / POWER / THRASH / DOOM, client ids 3170-3173);
//!   4. Superfans' level cap of 21: 2 or more players at level 20+, or 5 or more at 19+ (one player past 19 can
//!      be HEARTSTEEL: K'Sante's sticker adds a level and raises the cap; ~700 archived games, 12-22);
//!   5. when the screen read misses the name (Nico 2026-12-19: 11 games this week found it late or never), the
//!      game's own state: Maestro's screens hold 4 cards (every other headliner's 3: 2 of 2 Maestro games and none of
//!      62 others, 12-12..12-19), and only HEARTSTEEL puts a band member's sticker on a card.
//!
//! Every detection says how it was found. Nothing is guessed from win rates.

/// (key, the name the engine takes, names the announcement may use)
const HEADLINERS: &[(&str, &str, &[&str])] = &[
    ("debonair", "Debonair", &["debonair"]),
    // its title names the member's skin line ("PROJECT: Master Yi", "Psy-Ops Sona"; "Rise with Command Line." under it)
    ("commandline", "Command Line", &["commandline", "project", "psyops"]),
    ("maestro", "Maestro", &["maestro"]),
    ("heartsteel", "HEARTSTEEL", &["heartsteel"]),
    // no plain "kda": players carry it as a name tag ("KDA nico", NicoPC 2026-11-28). The OCR reads the banner's
    // "K/DA" as "KIDA" (alone mid-screen at ~5 s, then "KIDA Akali" top left: 6 of 6 K/DA games 12-10..12-23 found it
    // only by its panel, 4-6 min in), so "kida" alone or the band's own members after it
    (
        "kda",
        "K/DA",
        &[
            "kida",
            "kidaahri",
            "kidaakali",
            "kidaevelynn",
            "kidakaisa",
            "kidaseraphine",
            "kdaahri",
            "kdaakali",
            "kdaevelynn",
            "kdakaisa",
            "kdaseraphine",
        ],
    ),
    // Superfans' title names a fan, not the band ("Esports Fan Trundle", "Cosplayer Neeko": 4 games found it by levels
    // at ~13.5 min instead)
    ("superfans", "Superfans", &["superfans", "esportsfan", "cosplayer"]),
    ("pentakill", "Pentakill", &["pentakill"]),
    ("truedamage", "True Damage", &["truedamage"]),
    ("spacegroove", "Space Groove", &["spacegroove", "disco"]),
    ("beeband", "The Bee Band", &["thebeeband", "beeband"]),
    ("cafecuties", "Cafe Cuties", &["cafecuties"]),
    ("arcade", "Arcade", &["arcade", "bitrush"]),
    ("lailusion", "La Ilusion", &["lailusion"]),
];

/// Pentakill's own augment cards (client ids): only that headliner offers them.
const PENTAKILL_CARDS: [i64; 4] = [3170, 3171, 3172, 3173];

/// Lowercase letters and digits only, accents dropped: the game writes "La Ilusión" and the OCR reads it as "Ilusión"
/// or "Ilusiön" (Sivir 2026-12-21: "La Ilusiön Renata Glasc" all game, never matched "lailusion").
fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).map(fold).collect()
}

/// A Latin letter with an accent as its plain letter.
fn fold(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a',
        'ç' => 'c',
        'è' | 'é' | 'ê' | 'ë' => 'e',
        'ì' | 'í' | 'î' | 'ï' => 'i',
        'ñ' => 'n',
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o',
        'ù' | 'ú' | 'û' | 'ü' => 'u',
        'ý' | 'ÿ' => 'y',
        _ => c,
    }
}

/// Game time (s) before which no announcement can be on screen: a read then is a frame left from the game before
/// (shadow reader, Sivir 2026-12-21: "Pentakill" at 0.2 s, the game before's headliner, then La Ilusion all game).
pub const ANNOUNCE_FROM: f64 = 3.0;

fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().abs_diff(b.len()) > 2 {
        return 9;
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            cur.push((prev[j + 1] + 1).min(cur[j] + 1).min(prev[j] + usize::from(ca != cb)));
        }
        prev = cur;
    }
    prev[b.len()]
}

/// `n` starts with `a`, or (9 letters or more) with `a` and one letter misread (Cassiopeia 2026-12-14: "La Ilusi6n").
fn starts_like(n: &str, a: &str) -> bool {
    let k = a.chars().count();
    n.starts_with(a) || (k >= 9 && n.chars().count() >= k && distance(&n.chars().take(k).collect::<String>(), a) <= 1)
}

/// The headliner a text line names, when the line is (almost) only that name. Short names (K/DA, Disco) must match
/// exactly; longer ones allow one misread letter (two from 10 letters).
pub fn from_line(text: &str) -> Option<&'static str> {
    let n = norm(text);
    // the headliner's own HUD panel, top right all game (NicoPC 2026-11-28)
    if n.starts_with("collectallcards") || distance(&n, "collectallcards") <= 2 {
        return Some("K/DA");
    }
    if n.starts_with("collectcoins") {
        return Some("Arcade");
    }
    // the start announcement's title, "<band> <champion>" ("Bit Rush Riven", top left): a long band name first
    if let Some((_, name, _)) = HEADLINERS
        .iter()
        .find(|(_, _, aliases)| aliases.iter().any(|a| a.len() >= 6 && starts_like(&n, a) && n.len() <= a.len() + 14))
    {
        return Some(name);
    }
    if n.len() < 3 || n.len() > 16 {
        return None;
    }
    HEADLINERS.iter().find_map(|(_, name, aliases)| {
        aliases
            .iter()
            .any(|a| n == *a || (a.len() >= 7 && distance(&n, a) <= if a.len() >= 10 { 2 } else { 1 }))
            .then_some(*name)
    })
}

/// One game's headliner and how it was found.
#[derive(Default, Debug, Clone, PartialEq)]
pub struct Detector {
    pub name: Option<&'static str>,
    pub how: Option<&'static str>,
}

impl Detector {
    fn set(&mut self, name: &'static str, how: &'static str) {
        if self.name.is_none() {
            self.name = Some(name);
            self.how = Some(how);
        }
    }

    /// Text lines read off the screen (the card area or the HUD strip).
    pub fn lines<'a>(&mut self, texts: impl IntoIterator<Item = &'a str>) {
        for t in texts {
            if let Some(h) = from_line(t) {
                self.set(h, if norm(t).starts_with("collect") { "its HUD panel" } else { "announcement" });
            }
        }
    }

    /// The cards on offer.
    pub fn cards(&mut self, ids: &[i64]) {
        if ids.iter().any(|a| PENTAKILL_CARDS.contains(a)) {
            self.set("Pentakill", "its own cards");
        }
    }

    /// A screen the tracker accepted (its cards, read the same twice): 4 cards is Maestro's.
    pub fn screen(&mut self, offer: &[i64]) {
        if offer.len() == 4 {
            self.set("Maestro", "4 cards on a screen");
        }
    }

    /// A HEARTSTEEL sticker read on a card on offer (augscan::stickers).
    pub fn sticker(&mut self) {
        self.set("HEARTSTEEL", "a sticker on its cards");
    }

    /// Every player's level. HEARTSTEEL games in the archive have at most one player at 20-21 and at most 4 at 19+;
    /// Superfans games have 2+ at 20+ and 8-10 at 19+.
    pub fn levels(&mut self, levels: impl IntoIterator<Item = u64>) {
        let (mut at20, mut at19) = (0, 0);
        for l in levels {
            at20 += (l >= 20) as u32;
            at19 += (l >= 19) as u32;
        }
        if at20 >= 2 || at19 >= 5 {
            self.set("Superfans", "levels past 19");
        }
    }

    /// The tracker's view of it.
    pub fn for_tracker(&self) -> augtrack::Headliner {
        match self.name {
            Some("Pentakill") => augtrack::Headliner::Pentakill,
            Some("Superfans") => augtrack::Headliner::Superfans,
            Some("K/DA") => augtrack::Headliner::Kda,
            _ => augtrack::Headliner::None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_from_the_announcement() {
        assert_eq!(from_line("K/DA"), None);
        assert_eq!(from_line("KD A"), None);
        assert_eq!(from_line("KDA nico"), None);
        assert_eq!(from_line("Bit Rush Riven"), Some("Arcade"));
        assert_eq!(from_line("COLLECT COINS BY GETTING TAKEDOWNS"), Some("Arcade"));
        assert_eq!(from_line("We're Bit Rush. Got soundtracks and extra lives for you."), None);
        assert_eq!(from_line("Command Line"), Some("Command Line"));
        assert_eq!(from_line("HEARTSTEEL"), Some("HEARTSTEEL"));
        assert_eq!(from_line("HEARTSTEFL"), Some("HEARTSTEEL"));
        assert_eq!(from_line("Disco"), Some("Space Groove"));
        assert_eq!(from_line("KDA is here tonight"), None);
        assert_eq!(from_line("Archmage"), None);
        assert_eq!(from_line("Kda1"), None);
    }

    #[test]
    fn la_ilusion_with_its_accent() {
        // OCR lines from Sivir 2026-12-21 (game 5703326538) and the game's own spelling
        assert_eq!(from_line("La Ilusiön Renata Glasc"), Some("La Ilusion"));
        assert_eq!(from_line("La Ilusión Sivir"), Some("La Ilusion"));
        assert_eq!(from_line("La Ilusion"), Some("La Ilusion"));
        assert_eq!(from_line("La Ilusi6n Cassiopeia"), Some("La Ilusion"));
    }

    #[test]
    fn kda_and_superfans_from_their_titles() {
        // read as logged (12-10..12-23)
        assert_eq!(from_line("KIDA"), Some("K/DA"));
        assert_eq!(from_line("KIDA Akali"), Some("K/DA"));
        assert_eq!(from_line("KIDA Kai'Sa"), Some("K/DA"));
        assert_eq!(from_line("K/DA Evelynn"), Some("K/DA"));
        // the name tag stays out, misread too (La Ilusion game, 387 s)
        assert_eq!(from_line("KIDA n,"), None);
        assert_eq!(from_line("KIDA nico"), None);
        assert_eq!(from_line("Esports Fan Trundle"), Some("Superfans"));
        assert_eq!(from_line("Cosplayer Neeko"), Some("Superfans"));
        assert_eq!(from_line("PROJECT: Master Yi"), Some("Command Line"));
        assert_eq!(from_line("Psy-Ops Sona"), Some("Command Line"));
    }

    #[test]
    fn kda_from_its_card_panel() {
        let mut d = Detector::default();
        d.lines(["45 vs 42", "COLLECT ALL CARDS", "REWARD"]);
        assert_eq!(d.name, Some("K/DA"));
        assert_eq!(d.how, Some("its HUD panel"));
        assert_eq!(d.for_tracker(), augtrack::Headliner::Kda);
        assert_eq!(from_line("COLLECT ALL CARD5"), Some("K/DA"));
    }

    #[test]
    fn pentakill_cards_and_superfans_levels() {
        let mut d = Detector::default();
        d.cards(&[1001, 3171, 1002]);
        assert_eq!(d.name, Some("Pentakill"));
        let mut d = Detector::default();
        d.levels([19, 18, 17]);
        assert_eq!(d.name, None);
        // HEARTSTEEL: one K'Sante sticker holder past the usual cap
        d.levels([21, 19, 19, 18, 18, 17, 17, 16, 16, 15]);
        assert_eq!(d.name, None);
        d.levels([20, 20, 18]);
        assert_eq!(d.name, Some("Superfans"));
        let mut d = Detector::default();
        d.levels([19, 19, 19, 19, 19, 18]);
        assert_eq!(d.name, Some("Superfans"));
    }

    #[test]
    fn maestro_and_heartsteel_from_the_screens_when_no_name_was_read() {
        let mut d = Detector::default();
        d.screen(&[1001, 1002, 1003]);
        assert_eq!(d.name, None);
        d.screen(&[1088, 1194, 1053, 2135]);
        assert_eq!((d.name, d.how), (Some("Maestro"), Some("4 cards on a screen")));
        let mut d = Detector::default();
        d.sticker();
        assert_eq!((d.name, d.how), (Some("HEARTSTEEL"), Some("a sticker on its cards")));
        // a name read first stays
        let mut d = Detector::default();
        d.lines(["Debonair"]);
        d.screen(&[1, 2, 3, 4]);
        d.sticker();
        assert_eq!(d.name, Some("Debonair"));
    }

    #[test]
    fn the_first_signal_stays() {
        let mut d = Detector::default();
        d.lines(["Debonair"]);
        d.levels([20, 21]);
        assert_eq!(d.name, Some("Debonair"));
    }
}
