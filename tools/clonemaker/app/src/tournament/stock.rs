//! Local-only Project Rio matchup export and installation.
pub(crate) mod hook;
mod install;
#[cfg(test)]
mod matrix;
use super::{encode_rio_matchup, hash, message, publish, BASE_SHA256, STANDARD};
use crate::rio_version;
use base64::Engine;
pub(crate) use install::install;
use mssb_clone_core::{
    binary::Dol,
    disc::Disc,
    stock_pack::{self, Appearance, Coverage},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File},
    io::Write,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Input {
    lineup: Lineup,
    hud: Value,
    art: BTreeMap<String, Art>,
    expected_pack_sha256: Option<String>,
    expected_hud_sha256: Option<String>,
    expected_lineup_sha256: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Art {
    kit: BTreeMap<String, String>,
    individual: BTreeMap<String, String>,
    kit_overlay: BTreeMap<String, String>,
    player_overlay: BTreeMap<String, String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Summary {
    pub(crate) folder: PathBuf,
    pub(crate) pack_name: String,
    pub(crate) pack_sha256: String,
    pub(crate) hook_sha256: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) rehearsal_code: Option<&'static str>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(crate) hud_sha256: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(crate) lineup_sha256: String,
    pub(crate) files: usize,
    pub(crate) coverage: Vec<Coverage>,
    pub(crate) warnings: Vec<String>,
    pub(crate) duplicate_looks: bool,
    pub(crate) installation: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Lineup {
    format: String,
    book_id: String,
    game_id: String,
    version: String,
    confirmed: bool,
    tag_set_id: i32,
    stadium: String,
    rehearsal: bool,
    star_skills: bool,
    mercy: bool,
    start_game_id: String,
    #[serde(
        default,
        deserialize_with = "start_method",
        skip_serializing_if = "Option::is_none"
    )]
    start_method: Option<String>,
    agreed: bool,
    away: Side,
    home: Side,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Side {
    team_id: String,
    abbreviation: String,
    display_name: String,
    player: String,
    port: u8,
    logo: u8,
    players: [Batter; 9],
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Batter {
    player_id: String,
    display_name: String,
    number: String,
    source_char_id: usize,
    character: String,
    batting_hand: String,
    fielding_hand: String,
    fielding_position: u8,
    captain: bool,
    superstar: bool,
}

fn text(s: &str) -> bool {
    !s.is_empty() && s.len() <= 256 && s.trim() == s && !s.chars().any(char::is_control)
}

fn hand(s: &str) -> Result<u8, String> {
    match s {
        "Right" => Ok(0),
        "Left" => Ok(1),
        _ => Err("Choose Right or Left.".into()),
    }
}

fn start_method<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    let value = String::deserialize(deserializer)?;
    if value != "menu" {
        return Err(serde::de::Error::custom(
            "Omit startMethod for Fast Reset or use menu.",
        ));
    }
    Ok(Some(value))
}

/// The digest of the starting HUD for an official Fast Reset lineup.
pub(crate) fn official_start_digest(lineup: &Value) -> Result<String, String> {
    let l: Lineup = serde_json::from_value(lineup.clone()).map_err(message)?;
    if l.rehearsal || l.menu() {
        return Err("Only an official Fast Reset game has this digest.".into());
    }
    let hud = encode_rio_matchup(l.starting_hud()?)?;
    Ok(format!("{:x}", Sha256::digest(hud.as_bytes())))
}

const MENU_GUIDE:&str="Menu pilot only. Use a local rehearsal or an approved mode that supports the slot tags and lineup rules. Never add personal Gecko codes to an official mode. Use Rio’s native menus. Do not load a HUD. Enter the confirmed controller ports, sides, batting order, field positions, hands, captains and Superstars. Stop if any choice is unavailable. Verify both lineups and the active pack before play.";

impl Lineup {
    fn menu(&self) -> bool {
        self.start_method.is_some()
    }

    fn check_stars(&self) -> Result<(), String> {
        let mut players = self.away.players.iter().chain(&self.home.players);
        if !rio_version::fast_reset_stars(&self.version) && players.any(|p| p.superstar) {
            return Err("Fast Reset with Superstars needs Rio 2.3.2. Rio 2.3.0 starts them without their bonus. Confirm this lineup for Rio 2.3.2, or keep it and stop this export.".into());
        }
        Ok(())
    }

    fn check_menu_row(side: &Side, index: usize, p: &Batter) -> Result<(), String> {
        if p.superstar && p.fielding_position == 0 {
            return Err("A starting pitcher cannot be a Superstar.".into());
        }
        if p.captain {
            if !super::CAPTAINS.contains(&p.source_char_id) {
                return Err("Choose a character eligible for captain.".into());
            }
            if side.players[index + 1..]
                .iter()
                .any(|other| other.source_char_id == p.source_char_id)
            {
                return Err(format!(
                    "For menu play the last {} in the {} batting order must be captain.",
                    p.character, side.abbreviation
                ));
            }
        }
        Ok(())
    }

    fn starting_hud(&self) -> Result<Value, String> {
        rio_version::check("This lineup is for", &json!(self.version))?;
        let id = &self.start_game_id;
        if self.format != "mssb-stock-lineup-v1"
            || !self.confirmed
            || !text(&self.game_id)
            || !text(&self.book_id)
            || !(1..=13).contains(&id.len())
            || id.starts_with('0')
            || !id
                .bytes()
                .all(|v| v.is_ascii_hexdigit() && !v.is_ascii_uppercase())
            || self.away.team_id == self.home.team_id
            || self.away.player == self.home.player
            || (self.away.port == 0) == (self.home.port == 0)
            || (if self.rehearsal {
                self.tag_set_id != -1
            } else {
                self.tag_set_id <= 0
            })
        {
            return Err("Check the confirmed lineup, P1 port, lobby names and game mode.".into());
        }
        let stadium = [
            "Mario Stadium",
            "Bowser Castle",
            "Wario Palace",
            "Yoshi Park",
            "Peach Garden",
            "DK Jungle",
        ]
        .iter()
        .position(|s| *s == self.stadium)
        .ok_or("Unknown stadium.")?;
        let mut hud = json!({
            "Version": self.version, "GameID": id, "TagSetID": self.tag_set_id,
            "Loaded from HUD": 0, "StadiumID": stadium, "Innings Selected": 9,
            "First Batting Team": u8::from(self.away.port != 0),
            "Star Skills On": u8::from(self.star_skills), "Mercy On": u8::from(self.mercy),
            "Event Num": "0a", "Inning": 1, "Half Inning": 0,
            "Balls": 0, "Strikes": 0, "Outs": 0, "Star Chance": 0,
            "Pitcher Stamina": 10, "Chemistry Links on Base": 0,
            "Num Outs During Play": 0, "Batter Roster Loc": 0
        });
        let mut ids = BTreeSet::new();
        for (team, label, s) in [("0", "Away", &self.away), ("1", "Home", &self.home)] {
            if ![&s.team_id, &s.abbreviation, &s.display_name, &s.player]
                .iter()
                .all(|v| text(v))
                || s.logo > 47
                || s.player == "No Player Selected"
                || s.port > 5
                || (s.port >= 4 && !self.rehearsal)
                || ((s.port >= 4) != (s.player == "CPU"))
                || s.players.iter().filter(|p| p.captain).count() != 1
            {
                return Err(format!("Check the {label} team, captain and port."));
            }
            for (field, v) in [
                ("Player", json!(s.player)),
                ("Port", json!(s.port)),
                ("Logo", json!(s.logo)),
                ("Score", json!(0)),
                ("Hits", json!(0)),
                ("Inning Scores", json!([0])),
                ("Stars", json!(0)),
                ("Batter Roster Loc", json!(0)),
            ] {
                hud[format!("{label} {field}")] = v;
            }
            let mut positions = BTreeSet::new();
            for (i, p) in s.players.iter().enumerate() {
                if self.menu() {
                    Self::check_menu_row(s, i, p)?;
                }
                if !text(&p.player_id)
                    || !text(&p.display_name)
                    || !ids.insert(&p.player_id)
                    || p.number.len() > 3
                    || !p.number.bytes().all(|v| v.is_ascii_digit())
                    || p.fielding_position > 8
                    || !positions.insert(p.fielding_position)
                    || CHARACTERS.get(p.source_char_id).copied() != Some(p.character.as_str())
                {
                    return Err(format!("Check {label} batter {}.", i + 1));
                }
                hud[format!("{label} Roster {i}")] = json!({
                    "Team": team, "RosterID": i, "CharID": p.source_char_id,
                    "Superstar": u8::from(p.superstar), "Captain": u8::from(p.captain),
                    "Fielding Hand": hand(&p.fielding_hand)?,
                    "Batting Hand": hand(&p.batting_hand)?,
                    "Fielding Position": p.fielding_position,
                    "Defensive Stats": {"Stamina": 10}
                });
                if team == "1" && p.fielding_position == 0 {
                    hud["Pitcher Roster Loc"] = json!(i);
                }
            }
        }
        Ok(if self.menu() { Value::Null } else { hud })
    }
}

/// Check and decode the art of one player. `total` counts all the art of one export.
pub(crate) fn appearance(
    character: usize,
    tag: u8,
    art: Art,
    total: &mut usize,
) -> Result<Appearance, String> {
    const MIB: usize = 1024 * 1024;
    let mut size = 0;
    let mut decode =
        |files: BTreeMap<String, String>| -> Result<BTreeMap<String, Vec<u8>>, String> {
            let mut result = BTreeMap::new();
            for (key, encoded) in files {
                if encoded.len() > ((16 * MIB).div_ceil(3) * 4)
                    || stock_pack::template_key(&key).is_none()
                {
                    return Err("Choose a template PNG up to 16 MiB.".into());
                }
                let bytes = STANDARD.decode(encoded).map_err(message)?;
                size += bytes.len();
                *total += bytes.len();
                if bytes.len() > 16 * MIB || size > 64 * MIB || *total > 256 * MIB {
                    return Err(
                        "Limit PNGs to 16 MiB each, 64 MiB per player and 256 MiB per game.".into(),
                    );
                }
                if bytes.len() < 24
                    || bytes[16..24]
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .any(|x| u32::from_be_bytes(*x) > 4096)
                {
                    return Err("Use a PNG at most 4096 pixels on either side.".into());
                }
                result.insert(key, bytes);
            }
            Ok(result)
        };
    Ok(Appearance {
        character,
        tag,
        kit: decode(art.kit)?,
        individual: decode(art.individual)?,
        kit_overlay: decode(art.kit_overlay)?,
        player_overlay: decode(art.player_overlay)?,
    })
}

fn appearances(l: &Lineup, mut art: BTreeMap<String, Art>) -> Result<Vec<Appearance>, String> {
    let mut total = 0;
    let mut out = Vec::new();
    for side in [&l.away, &l.home] {
        for (slot, p) in side.players.iter().enumerate() {
            out.push(appearance(
                p.source_char_id,
                0x10 + 9 * u8::from(side.port != 0) + slot as u8,
                art.remove(&p.player_id).unwrap_or_default(),
                &mut total,
            )?);
        }
    }
    if !art.is_empty() {
        return Err("Artwork refers to a player outside this lineup.".into());
    }
    Ok(out)
}

pub(crate) fn fingerprint(
    lineup: &Value,
    hud: &str,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<String, String> {
    let mut hash = Sha256::new();
    let mut field = |data: &[u8]| {
        hash.update((data.len() as u64).to_be_bytes());
        hash.update(data);
    };
    field(b"mssb-stock-matchup-v1");
    field(hook::CODE.as_bytes());
    field(encode_rio_matchup(lineup.clone())?.as_bytes());
    field(hud.as_bytes());
    for (key, data) in files {
        field(key.as_bytes());
        field(data);
    }
    Ok(format!("{:x}", hash.finalize()))
}

pub(crate) fn save(path: &Path, data: &[u8]) -> Result<(), String> {
    let mut f = File::create_new(path).map_err(message)?;
    f.write_all(data).map_err(message)?;
    f.sync_all().map_err(message)
}

enum Destination<'a> {
    Export(&'a Path),
    Profile(install::Profile<'a>),
    Menu(&'a Path),
}

fn save_pack(target: &Path, files: &BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    for (key, data) in files {
        save(&target.join(key), data)?;
    }
    Ok(())
}

pub(crate) fn write(input: Input, base: &Path, output: &Path) -> Result<Summary, String> {
    let parent = output.parent().ok_or("Choose a new matchup folder.")?;
    if fs::symlink_metadata(output).is_ok()
        || !fs::symlink_metadata(parent).map_err(message)?.is_dir()
    {
        return Err("Use a regular USA ISO and a new folder inside an existing directory.".into());
    }
    build(input, base, Destination::Export(output))
}

const NOT_A_FILE: &str = "Choose a regular USA ISO file.";

/// Reads the whole file, so ask only once for each disc.
pub(crate) fn is_clean_disc(file: &mut File) -> Result<bool, String> {
    Ok(hash(file)? == BASE_SHA256)
}

/// Read the verified disc and make sure that it stayed the same until the work was done.
pub(crate) fn with_clean_disc<T>(
    base: &Path,
    work: impl FnOnce(&Disc, &Dol) -> Result<T, String>,
) -> Result<T, String> {
    if !fs::symlink_metadata(base).map_err(message)?.is_file() {
        return Err(NOT_A_FILE.into());
    }
    let mut game = File::open(base).map_err(message)?;
    let initial = game.metadata().map_err(message)?;
    if !is_clean_disc(&mut game)? {
        return Err("Choose a clean GYQE01 revision 0 USA ISO.".into());
    }
    let disc = Disc::iso(base).map_err(message)?;
    let dol = Dol::new(disc.system("main.dol").map_err(message)?).map_err(message)?;
    let result = work(&disc, &dol)?;
    let current = fs::symlink_metadata(base).map_err(message)?;
    if !current.is_file()
        || initial.len() != current.len()
        || initial.modified().ok() != current.modified().ok()
    {
        return Err("The ISO changed during export.".into());
    }
    Ok(result)
}

fn build(input: Input, base: &Path, destination: Destination<'_>) -> Result<Summary, String> {
    if !fs::symlink_metadata(base).map_err(message)?.is_file() {
        return Err(NOT_A_FILE.into());
    }
    let l = input.lineup;
    let lineup = serde_json::to_value(&l).map_err(message)?;
    let starting = l.starting_hud()?;
    let (hud, hud_sha256, lineup_sha256) = if l.menu() {
        if !input.hud.is_null() || input.expected_hud_sha256.is_some() {
            return Err("A menu start cannot include a HUD or a HUD fingerprint.".into());
        }
        let canonical = encode_rio_matchup(lineup.clone())?;
        let digest = format!("{:x}", Sha256::digest(canonical.as_bytes()));
        if input
            .expected_lineup_sha256
            .is_some_and(|expected| expected != digest)
        {
            return Err("The lineup differs from the agreed fingerprint.".into());
        }
        (String::new(), String::new(), digest)
    } else {
        if input.expected_lineup_sha256.is_some() {
            return Err(
                "Fast Reset requires the HUD fingerprint instead of a lineup fingerprint.".into(),
            );
        }
        if input.hud != starting {
            return Err("The starting HUD differs from the confirmed lineup.".into());
        }
        l.check_stars()?;
        let hud = encode_rio_matchup(input.hud)?;
        let digest = format!("{:x}", Sha256::digest(hud.as_bytes()));
        if input
            .expected_hud_sha256
            .is_some_and(|expected| expected != digest)
        {
            return Err("The starting HUD differs from the agreed fingerprint.".into());
        }
        (hud, digest, String::new())
    };
    let players = appearances(&l, input.art)?;
    let pack = with_clean_disc(base, |disc, dol| {
        stock_pack::build_low_bits(disc, dol, &players).map_err(message)
    })?;

    let pack_sha256 = fingerprint(&lineup, &hud, &pack.files)?;
    if input
        .expected_pack_sha256
        .is_some_and(|expected| expected != pack_sha256)
    {
        return Err(
            "This build differs from the agreed matchup. Check the lineup and artwork. Re-export older matchups with the 65-line version on both computers."
                .into(),
        );
    }
    let pack_name = format!("League {}", &pack_sha256[..16]);
    let mut warnings = Vec::new();
    let profile = match &destination {
        Destination::Profile(p) => Some(p.root),
        Destination::Menu(dir) => Some(*dir),
        Destination::Export(_) => None,
    };
    if let Some(root) = profile {
        if let Err(issue) = hook::graphics(root, &pack_name) {
            warnings.push(issue);
        }
        if l.rehearsal && !hook::check_code(root)? {
            warnings.push("Save the supplied 65 lines as one Gecko code in your private Rio profile. Enable it in No Game Mode before checking the opening.".into());
        }
    }
    if l.menu() {
        warnings.push(MENU_GUIDE.into());
    }
    let mut duplicate_looks = false;
    let mut looks = BTreeMap::new();
    for (i, c) in pack.coverage.iter().enumerate() {
        let side = if i < 9 { &l.away } else { &l.home };
        let label = if i < 9 { "Away" } else { "Home" };
        let slot = format!("{label} {} #{}", side.abbreviation, i % 9 + 1);
        if c.near == 0 && c.far == 0 {
            warnings.push(format!("{slot} uses original textures."));
        }
        if let Some(other) = looks.insert((c.character, &c.look_id), slot.clone()) {
            let issue = format!(
                "{other} and {slot} have identical {} artwork.",
                side.players[i % 9].character
            );
            if !matches!(destination, Destination::Export(_)) {
                return Err(format!(
                    "{issue} Resolve duplicate appearances before installation."
                ));
            }
            duplicate_looks = true;
            warnings.push(issue);
        }
    }
    if players.iter().any(|p| p.character == 38) {
        warnings.push(
            "Petey uses indexed textures. Runtime palette changes may bypass replacements.".into(),
        )
    }
    let mut files = pack.files;
    let count = files.len();
    let description = json!({"name":pack_name,"game":"baseball","category":"character"});
    files.insert(
        "pack.json".into(),
        encode_rio_matchup(description)?.into_bytes(),
    );
    let (folder, installation) = match destination {
        Destination::Menu(root) => (root, Some(install::publish_menu(root, &pack_name, &files)?)),
        Destination::Profile(profile) => (
            profile.root,
            Some(profile.publish_received(&pack_name, &files, hud.as_bytes())?),
        ),
        Destination::Export(output) => {
            let parent = output.parent().ok_or("Choose a new matchup folder.")?;
            let stage = tempfile::Builder::new()
                .prefix(".stock-")
                .tempdir_in(parent)
                .map_err(message)?;
            let packs = stage.path().join("TexturePacks");
            let target = packs.join(&pack_name);
            for dir in [&packs, &target] {
                fs::create_dir(dir).map_err(message)?;
            }
            save_pack(&target, &files)?;
            if l.rehearsal {
                save(&stage.path().join(hook::FILE), hook::CODE.as_bytes())?;
            }
            let mut manifest = json!({
                "format":"mssb-stock-matchup-v1","lineup":lineup,"packSha256":pack_sha256
            });
            if l.menu() {
                manifest["lineupSha256"] = json!(lineup_sha256);
            } else {
                let hud_dir = stage.path().join("HudFiles");
                fs::create_dir(&hud_dir).map_err(message)?;
                save(&hud_dir.join("hud.json"), hud.as_bytes())?;
                manifest["hudSha256"] = json!(hud_sha256);
            }
            save(
                &stage.path().join("Matchup.json"),
                encode_rio_matchup(manifest)?.as_bytes(),
            )?;
            let readme = if l.menu() {
                format!("Project Rio {}\n{MENU_GUIDE}\n\nClose Rio. Copy the {pack_name} folder into TexturePacks in the Rio user folder. Open Rio. Disable conflicting packs and apply {pack_name} in Texture Pack Manager. Keep the existing HUD unchanged. Matchup.json contains the confirmed lineup. Compare both hashes before play. Keep the pack local. Do not distribute disc-derived textures.\n\nPack SHA-256 {pack_sha256}\nLineup SHA-256 {lineup_sha256}\n", l.version)
            } else {
                let mode = if l.rehearsal {
                    "Private rehearsal only. Select No Game Mode."
                } else {
                    "Tagged matchup. Confirm mode approval and support for the exact 65-line texture code with the organizer. Do not add personal Gecko codes to an official mode."
                };
                format!(
        "Project Rio {}\n{mode}\n\nClose Rio. Back up the current HUD. Copy the {pack_name} folder into the Rio user directory under TexturePacks. Copy HudFiles/hud.json into HudFiles. Open Rio and apply {pack_name} in Texture Pack Manager. Disable conflicting packs. Use Fast Reset with the confirmed player ports. Without slot tags the replacements will not load.\n\nKeep this folder local. Do not distribute the PNGs or other disc-derived artwork. Matchup.json contains the lineup and hashes only. Rebuild with the same clean disc and local artwork. Compare the full hashes before play.\n\nPack SHA-256 {pack_sha256}\nHUD SHA-256 {hud_sha256}\n", l.version)
            };
            let instructions = if l.rehearsal {
                "For a private test, use League-Player-Textures.txt in Rio. Disable older texture codes. Do not add this code to an official mode."
            } else {
                "Confirm this exact code with the mode owner. Do not add personal codes."
            };
            let readme = format!(
                "{readme}\n{instructions}\nTexture code SHA-256 {}\n",
                hook::digest()
            );
            save(&stage.path().join("README.txt"), readme.as_bytes())?;
            publish(stage.path(), output)?;
            (output, None)
        }
    };
    Ok(Summary {
        folder: folder.to_owned(),
        installation,
        pack_name,
        pack_sha256,
        hook_sha256: hook::digest(),
        rehearsal_code: l.rehearsal.then_some(hook::CODE),
        hud_sha256,
        lineup_sha256,
        files: count,
        coverage: pack.coverage,
        warnings,
        duplicate_looks,
    })
}

pub(crate) const CHARACTERS: [&str; 54] = [
    "Mario",
    "Luigi",
    "DK",
    "Diddy",
    "Peach",
    "Daisy",
    "Yoshi",
    "Baby Mario",
    "Baby Luigi",
    "Bowser",
    "Wario",
    "Waluigi",
    "Koopa(G)",
    "Toad(R)",
    "Boo",
    "Toadette",
    "Shy Guy(R)",
    "Birdo",
    "Monty",
    "Bowser Jr",
    "Paratroopa(R)",
    "Pianta(B)",
    "Pianta(R)",
    "Pianta(Y)",
    "Noki(B)",
    "Noki(R)",
    "Noki(G)",
    "Bro(H)",
    "Toadsworth",
    "Toad(B)",
    "Toad(Y)",
    "Toad(G)",
    "Toad(P)",
    "Magikoopa(B)",
    "Magikoopa(R)",
    "Magikoopa(G)",
    "Magikoopa(Y)",
    "King Boo",
    "Petey",
    "Dixie",
    "Goomba",
    "Paragoomba",
    "Koopa(R)",
    "Paratroopa(G)",
    "Shy Guy(B)",
    "Shy Guy(Y)",
    "Shy Guy(G)",
    "Shy Guy(Bk)",
    "Dry Bones(Gy)",
    "Dry Bones(G)",
    "Dry Bones(R)",
    "Dry Bones(B)",
    "Bro(F)",
    "Bro(B)",
];

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Input {
        let side = |team: &str, port: u8| {
            let players = (0..9)
                .map(|i| {
                    json!({
                    "playerId":format!("{team}-{i}"),"number":i.to_string(),"displayName":"Batter",
                    "sourceCharId":2,"character":"DK","fieldingPosition":(i+3)%9,
                    "captain":i==0,"superstar":i==1,"fieldingHand":"Right","battingHand":"Left"
                    })
                })
                .collect::<Vec<_>>();
            json!({"teamId":team,"abbreviation":team,"displayName":team,"player":team,"port":port,"logo":5,"players":players})
        };
        let lineup: Lineup = serde_json::from_value(json!({
            "format": "mssb-stock-lineup-v1", "bookId": "book", "gameId": "game",
            "version": "2.3.0", "confirmed": true, "startGameId": "abcdef1234567",
            "agreed": false, "mercy": false, "starSkills": true, "rehearsal": false,
            "tagSetId": 42, "stadium": "DK Jungle", "away": side("ABC", 1), "home": side("DEF", 0)
        }))
        .unwrap();
        let hud = lineup.starting_hud().unwrap();
        Input {
            lineup,
            hud,
            art: BTreeMap::new(),
            expected_pack_sha256: None,
            expected_hud_sha256: None,
            expected_lineup_sha256: None,
        }
    }

    #[test]
    fn locked_hud_and_swapped_ports() {
        let mut input = sample();
        let rows = appearances(&input.lineup, BTreeMap::new()).unwrap();
        assert_eq!(
            (rows[0].tag, rows[8].tag, rows[9].tag, rows[17].tag),
            (0x19, 0x21, 0x10, 0x18)
        );
        assert_eq!(input.hud["Away Roster 1"]["Team"], "0");
        assert_eq!(input.hud["Away Roster 1"]["Superstar"], 1);
        assert_eq!(input.hud["Pitcher Roster Loc"], 6);
        assert_eq!(input.hud["First Batting Team"], 1);
        let mut doc = serde_json::to_value(&input.lineup).unwrap();
        doc["away"]["players"][0]["art"] = json!("forbidden");
        assert!(serde_json::from_value::<Lineup>(doc).is_err());
        input.lineup.home.players[4].player_id = "ABC-2".into();
        assert!(input.lineup.starting_hud().is_err());
    }

    #[test]
    fn only_supported_versions_and_only_232_starts_superstars() {
        let mut input = sample();
        for version in ["2.3.0", "2.3.1", "2.3.2"] {
            input.lineup.version = version.into();
            assert_eq!(input.lineup.starting_hud().unwrap()["Version"], version);
            assert_eq!(input.lineup.check_stars().is_ok(), version == "2.3.2");
        }
        for version in ["2.3.3", "2.2.0", ""] {
            input.lineup.version = version.into();
            assert!(input
                .lineup
                .starting_hud()
                .unwrap_err()
                .contains("supports Rio"));
        }
        input.lineup.version = "2.3.0".into();
        for p in input.lineup.away.players.iter_mut() {
            p.superstar = false;
        }
        assert!(input.lineup.check_stars().is_err());
        for p in input.lineup.home.players.iter_mut() {
            p.superstar = false;
        }
        assert!(input.lineup.check_stars().is_ok());
    }

    #[test]
    fn cannot_inject_png_paths_or_extra_players() {
        let mut input = sample();
        input.art.insert("extra".into(), Art::default());
        assert!(appearances(&input.lineup, input.art).is_err());
        let mut art = Art::default();
        art.kit.insert("../t01_8x8.png".into(), "AAAA".into());
        assert!(appearances(&input.lineup, BTreeMap::from([("ABC-0".into(), art)])).is_err());
    }

    #[test]
    fn digest_depends_on_identity_hud_names_and_content() {
        let a = json!({"b":1,"a":2});
        let files = BTreeMap::from([("a".into(), vec![1])]);
        let hash = fingerprint(&a, "{}", &files).unwrap();
        assert_eq!(
            hash,
            fingerprint(&json!({"a":2,"b":1}), "{}", &files).unwrap()
        );
        assert_ne!(hash, fingerprint(&json!({}), "{}", &files).unwrap());
        assert_ne!(hash, fingerprint(&a, "[]", &files).unwrap());
        for (name, byte) in [("b", 1), ("a", 2)] {
            assert_ne!(
                hash,
                fingerprint(&a, "{}", &BTreeMap::from([(name.into(), vec![byte])])).unwrap()
            );
        }
    }

    fn playable() -> Input {
        let mut input = sample();
        for side in [&mut input.lineup.away, &mut input.lineup.home] {
            for p in &mut side.players {
                p.superstar = false;
            }
        }
        input.hud = input.lineup.starting_hud().unwrap();
        input
    }

    #[test]
    fn reject_unsupported_stars_or_wrong_hud_before_build() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("base");
        fs::write(&path, []).unwrap();
        let out = root.path().join("matchup");
        assert!(write(sample(), &path, &out)
            .err()
            .unwrap()
            .contains("Superstar"));
        let mut input = playable();
        input.expected_hud_sha256 = Some("0".repeat(64));
        assert!(write(input, &path, &out)
            .err()
            .unwrap()
            .contains("fingerprint"));
        assert!(!out.exists());
    }

    #[test]
    #[ignore = "needs a clean local USA ISO"]
    fn export_local() {
        let base = std::env::var_os("STOCK_ISO").unwrap();
        let base = Path::new(&base);
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("matchup");
        let mut input = playable();
        input.hud["Away Port"] = json!(0);
        assert!(write(input, base, &folder).err().unwrap().contains("HUD"));
        assert!(!folder.exists());
        let result = write(playable(), base, &folder).unwrap();
        let pack = folder.join("TexturePacks").join(&result.pack_name);
        assert!(pack.join("pack.json").is_file());
        assert_eq!(fs::read_dir(pack).unwrap().count(), result.files + 1);
        assert!(result.warnings.iter().any(|s| s.contains("identical")));
        let doc: Value =
            serde_json::from_slice(&fs::read(folder.join("Matchup.json")).unwrap()).unwrap();
        assert_eq!(doc.as_object().unwrap().len(), 4);
        assert_eq!(doc["packSha256"], result.pack_sha256);
        assert!(serde_json::to_value(&result)
            .unwrap()
            .get("lineupSha256")
            .is_none());
        assert!(doc["lineup"].get("startMethod").is_none());
        let hud = fs::read(folder.join("HudFiles/hud.json")).unwrap();
        assert_eq!(format!("{:x}", Sha256::digest(&hud)), result.hud_sha256);
        assert_eq!(
            serde_json::from_slice::<Value>(&hud).unwrap(),
            playable().hud
        );
        assert!(write(playable(), base, &folder).is_err());
        let mut input = playable();
        input.expected_pack_sha256 = Some("0".repeat(64));
        let other = temp.path().join("second");
        assert!(write(input, base, &other).err().unwrap().contains("agreed"));
        assert!(!other.exists());
        eprintln!("{} PNGs, {}", result.files, result.pack_sha256);
    }

    #[test]
    fn overlays_are_optional_and_follow_permanent_ids() {
        let mut l = playable().lineup;
        let png = |v| mssb_clone_core::custom_textures::rgba_png(8, 8, &[v; 256]).unwrap();
        let old: Art = serde_json::from_value(json!({"kit":{},"individual":{}})).unwrap();
        assert!(old.kit_overlay.is_empty() && old.player_overlay.is_empty());
        let new: Art = serde_json::from_value(json!({
            "kitOverlay":{"t01_8x8.png":STANDARD.encode(png(1))},
            "playerOverlay":{"t01_8x8.png":STANDARD.encode(png(2))}
        }))
        .unwrap();

        std::mem::swap(&mut l.away.players[1], &mut l.home.players[1]);
        let slots = appearances(&l, BTreeMap::from([("ABC-1".into(), new)])).unwrap();
        assert!(slots[1].player_overlay.is_empty());
        assert_eq!(slots[10].kit_overlay["t01_8x8.png"], png(1));
        assert_eq!(slots[10].player_overlay["t01_8x8.png"], png(2));
    }

    #[test]
    fn install_requires_both_complete_fingerprints() {
        let temp = tempfile::tempdir().unwrap();
        for (pack, hud) in [
            (None, None),
            (Some("a".repeat(64)), None),
            (None, Some("b".repeat(64))),
            (Some("a".repeat(63)), Some("b".repeat(64))),
            (Some("a".repeat(64)), Some("g".repeat(64))),
        ] {
            let mut input = playable();
            input.expected_pack_sha256 = pack;
            input.expected_hud_sha256 = hud;
            assert!(install(input, temp.path(), temp.path())
                .err()
                .unwrap()
                .contains("both full"));
        }
    }

    #[test]
    #[ignore = "needs a clean local USA ISO"]
    fn install_received_matchup() {
        let base = std::env::var_os("STOCK_ISO").unwrap();
        let base = Path::new(&base);
        let tmp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(tmp.path()).unwrap();
        for path in ["HudFiles", "TexturePacks", "Config"] {
            fs::create_dir(root.join(path)).unwrap();
        }
        let duplicates = write(playable(), base, &root.join("preview")).unwrap();
        assert!(duplicates.installation.is_none());
        assert_eq!(
            serde_json::to_value(&duplicates).unwrap()["duplicateLooks"],
            true
        );
        let mut input = playable();
        input.expected_hud_sha256 = Some(duplicates.hud_sha256);
        input.expected_pack_sha256 = Some(duplicates.pack_sha256);
        assert!(install(input, base, &root)
            .err()
            .unwrap()
            .contains("identical"));
        let unique = || {
            let mut input = playable();
            for (i, p) in input
                .lineup
                .away
                .players
                .iter_mut()
                .chain(&mut input.lineup.home.players)
                .enumerate()
            {
                p.source_char_id = i;
                p.character = CHARACTERS[i].into();
            }
            input.hud = input.lineup.starting_hud().unwrap();
            input
        };
        let exported = write(unique(), base, &root.join("export")).unwrap();
        let received = || {
            let mut input = unique();
            input.expected_hud_sha256 = Some(exported.hud_sha256.clone());
            input.expected_pack_sha256 = Some(exported.pack_sha256.clone());
            input
        };
        let mut stars = sample();
        stars.expected_hud_sha256 = Some(exported.hud_sha256.clone());
        stars.expected_pack_sha256 = Some(exported.pack_sha256.clone());
        assert!(install(stars, base, &root)
            .err()
            .unwrap()
            .contains("Superstar"));
        let mut wrong_pack = received();
        wrong_pack.expected_pack_sha256 = Some("0".repeat(64));
        assert!(install(wrong_pack, base, &root)
            .err()
            .unwrap()
            .contains("agreed"));
        let mut wrong_hud = received();
        wrong_hud.expected_hud_sha256 = Some("0".repeat(64));
        assert!(install(wrong_hud, base, &root)
            .err()
            .unwrap()
            .contains("fingerprint"));
        for path in ["HudFiles", "TexturePacks", "Config"] {
            assert_eq!(fs::read_dir(root.join(path)).unwrap().count(), 0);
        }
        let installed = install(received(), base, &root).unwrap();
        assert!(!installed.duplicate_looks);
        assert_eq!(installed.pack_sha256, exported.pack_sha256);
        assert!(installed.installation.unwrap().contains("apply"));
        assert_eq!(
            fs::read(root.join("HudFiles/hud.json")).unwrap(),
            fs::read(root.join("export/HudFiles/hud.json")).unwrap()
        );
        let rel = Path::new("TexturePacks").join(exported.pack_name);
        let pack = root.join(&rel);
        assert_eq!(fs::read_dir(&pack).unwrap().count(), exported.files + 1);
        for item in fs::read_dir(root.join("export").join(rel)).unwrap() {
            let item = item.unwrap();
            assert!(
                fs::read(item.path()).unwrap() == fs::read(pack.join(item.file_name())).unwrap()
            );
        }
        assert_eq!(fs::read_dir(root.join("Config")).unwrap().count(), 0);
    }

    fn menu_input() -> Input {
        let mut input = sample();
        input.lineup.start_method = Some("menu".into());
        for (i, p) in input
            .lineup
            .away
            .players
            .iter_mut()
            .chain(&mut input.lineup.home.players)
            .enumerate()
        {
            p.source_char_id = i;
            p.character = CHARACTERS[i].to_owned();
        }
        input.hud = Value::Null;
        input
    }

    #[test]
    fn only_explicit_menu_allows_selected_superstars() {
        let mut lineup = serde_json::to_value(sample().lineup).unwrap();
        assert!(lineup.get("startMethod").is_none());
        for invalid in [
            Value::Null,
            json!("file"),
            json!("Menu"),
            json!(true),
            json!({"menu":null}),
        ] {
            lineup["startMethod"] = invalid;
            assert!(serde_json::from_value::<Lineup>(lineup.clone()).is_err());
        }
        lineup["startMethod"] = json!("menu");
        let mut l = serde_json::from_value::<Lineup>(lineup).unwrap();
        assert!(l.starting_hud().unwrap_err().contains("last DK"));
        for side in [&mut l.away, &mut l.home] {
            side.players[0].captain = false;
            side.players[8].captain = true;
        }
        assert_eq!(l.starting_hud().unwrap(), Value::Null);
        l.away.players[6].superstar = true;
        assert!(l.starting_hud().unwrap_err().contains("pitcher"));
        l.away.players[6].superstar = false;
        l.away.players[8].source_char_id = 40;
        l.away.players[8].character = "Goomba".into();
        assert!(l.starting_hud().unwrap_err().contains("eligible"));
    }

    #[test]
    fn reject_mixed_start_inputs() {
        let temp = tempfile::tempdir().unwrap();
        let base = temp.path().join("base");
        fs::write(&base, []).unwrap();
        let out = temp.path().join("match");
        let mut input = menu_input();
        input.hud = sample().hud;
        assert!(write(input, &base, &out)
            .err()
            .unwrap()
            .contains("cannot include"));
        let mut input = menu_input();
        input.expected_hud_sha256 = Some("a".repeat(64));
        assert!(write(input, &base, &out)
            .err()
            .unwrap()
            .contains("HUD fingerprint"));
        let mut input = playable();
        input.expected_lineup_sha256 = Some("a".repeat(64));
        assert!(write(input, &base, &out)
            .err()
            .unwrap()
            .contains("Fast Reset"));
        let mut input = menu_input();
        input.expected_pack_sha256 = Some("a".repeat(64));
        assert!(install(input, &base, temp.path())
            .err()
            .unwrap()
            .contains("both full"));
        assert!(!out.exists());
    }

    #[test]
    #[ignore = "needs a clean local USA ISO"]
    fn menu_export_and_install_preserve_the_previous_hud() {
        let base = PathBuf::from(std::env::var_os("STOCK_ISO").unwrap());
        let scratch = tempfile::tempdir().unwrap();
        let root = scratch.path().canonicalize().unwrap();
        let out = root.join("menu-export");
        let result = write(menu_input(), &base, &out).unwrap();
        assert!(!out.join("HudFiles").exists());
        let doc: Value =
            serde_json::from_slice(&fs::read(out.join("Matchup.json")).unwrap()).unwrap();
        let l = serde_json::to_value(menu_input().lineup).unwrap();
        let expected = format!(
            "{:x}",
            Sha256::digest(encode_rio_matchup(l.clone()).unwrap().as_bytes())
        );
        assert_eq!(
            doc,
            json!({"format":"mssb-stock-matchup-v1","lineup":l,"lineupSha256":expected,"packSha256":result.pack_sha256})
        );
        assert_eq!(result.lineup_sha256, expected);
        let serialized = serde_json::to_value(&result).unwrap();
        assert!(serialized.get("hudSha256").is_none());
        assert_eq!(serialized["lineupSha256"], expected);
        let rel = Path::new("TexturePacks").join(&result.pack_name);
        let mut images = BTreeMap::new();
        for e in fs::read_dir(out.join(&rel)).unwrap() {
            let file = e.unwrap();
            let name = file.file_name().into_string().unwrap();
            if name.ends_with(".png") {
                images.insert(name, fs::read(file.path()).unwrap());
            }
        }
        assert_eq!(fingerprint(&l, "", &images).unwrap(), result.pack_sha256);
        let received = || {
            let mut input = menu_input();
            input.expected_lineup_sha256 = Some(expected.clone());
            input.expected_pack_sha256 = Some(result.pack_sha256.clone());
            input
        };
        for name in ["HudFiles", "Config", "TexturePacks"] {
            fs::create_dir(root.join(name)).unwrap();
        }
        let hud = root.join("HudFiles/hud.json");
        fs::write(&hud, b"previous").unwrap();
        let mut altered = received();
        altered.lineup.home.players[1].superstar = false;
        assert!(install(altered, &base, &root)
            .err()
            .unwrap()
            .contains("lineup differs"));
        let mut wrong = received();
        wrong.expected_pack_sha256 = Some("0".repeat(64));
        assert!(install(wrong, &base, &root)
            .err()
            .unwrap()
            .contains("agreed"));
        assert!(!root.join(&rel).exists());
        let installed = install(received(), &base, &root).unwrap();
        assert_eq!(installed.pack_sha256, result.pack_sha256);
        assert!(installed.installation.unwrap().contains("native menus"));
        assert_eq!(
            fs::read_dir(root.join(&rel)).unwrap().count(),
            images.len() + 1
        );
        assert_eq!(fs::read(&hud).unwrap(), b"previous");
        assert_eq!(fs::read_dir(root.join("HudFiles")).unwrap().count(), 1);
        assert_eq!(fs::read_dir(root.join("Config")).unwrap().count(), 0);
    }
}
