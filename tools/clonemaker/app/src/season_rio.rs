//! Save one club as a Project Rio roster file (format 1 of Rio's `roster-manager` branch), with the
//! artwork of its players as named looks. Rio 2.3.0 has no roster window yet. See docs/rio-rosters.md.
use crate::{
    rio_teams::save_json_dialog,
    season_files::{destination, fresh, original},
    tournament::{self, encode_rio_matchup, stock},
    tournament_library::safe_name,
};
use mssb_clone_core::{binary::Dol, disc::Disc, stock_pack};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
};
use tauri::AppHandle;

const LOOK_KEYS: [&str; 2] = ["Look", "Away Look"];
const README: &str = "Roster and player looks for Project Rio, from Front Office\n\nThe .json file is one club in the format of Rio's coming Rosters window. Rio 2.3.0 does not have\nthat window. When your Rio has it, close the window, copy the .json file into the Rosters folder of\nyour Rio user folder and open the window again.\n\nThe looks folder has one folder for each player look. The roster names them. Rio does not use them\nyet. Do not put them in TexturePacks: every copy of a character would then ask for the same files.\nUse Build pack in Front Office for games you play today.\n\nKeep the looks private. They can contain pictures from the game disc.\n";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Club {
    roster: Value,
    looks: BTreeMap<String, Look>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Look {
    character: usize,
    art: stock::Art,
}

type Files = BTreeMap<String, Vec<u8>>;

#[derive(Serialize)]
pub(crate) struct Saved {
    path: PathBuf,
    looks: usize,
    pictures: usize,
}

/// A look name is a folder name on every system, and never a path.
fn look_name(name: &str) -> bool {
    (1..=60).contains(&name.len())
        && name.contains('-')
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn check(club: &Club) -> Result<String, String> {
    let bad = || "Check the club before saving its Rio roster.".to_owned();
    let r = club.roster.as_object().ok_or_else(bad)?;
    let players = r.get("Players").and_then(Value::as_array).ok_or_else(bad)?;
    let name = r.get("Name").and_then(Value::as_str).ok_or_else(bad)?;
    if r.get("Roster Format") != Some(&json!(1))
        || players.len() != 9
        || r.contains_key("Texture Pack")
        || name.trim().is_empty()
    {
        return Err(bad());
    }
    let bench = match r.get("Bench") {
        None => &[][..],
        Some(list) => list.as_array().ok_or_else(bad)?,
    };
    let mut used = BTreeSet::new();
    for p in players.iter().chain(bench) {
        for look in LOOK_KEYS.iter().filter_map(|key| p.get(key)) {
            let look = look.as_str().ok_or_else(bad)?;
            // Each look belongs to one player and to the character that wears it.
            if !look_name(look)
                || !used.insert(look)
                || club.looks.get(look).map(|l| json!(l.character)) != p.get("CharID").cloned()
            {
                return Err(bad());
            }
        }
    }
    if used.len() != club.looks.len() {
        return Err(bad());
    }
    Ok(safe_name(name))
}

fn build(
    disc: &Disc,
    dol: &Dol,
    looks: BTreeMap<String, Look>,
) -> Result<BTreeMap<String, (usize, Files)>, String> {
    let mut total = 0;
    looks
        .into_iter()
        .map(|(name, look)| {
            let art = stock::appearance(look.character, 0x10, look.art, &mut total)?;
            let files =
                stock_pack::build_look(disc, dol, &art).map_err(|e| format!("{name}: {e}"))?;
            Ok((name, (look.character, files)))
        })
        .collect()
}

/// Both players compare this value. It covers each path and each picture, with their lengths.
fn fingerprint(files: &Files) -> String {
    let mut hash = Sha256::new();
    for (path, data) in files {
        for field in [path.as_bytes(), data] {
            hash.update((field.len() as u64).to_be_bytes());
            hash.update(field);
        }
    }
    format!("{:x}", hash.finalize())
}

fn write(mut club: Club, name: &str, base: &Path, output: &Path) -> Result<Saved, String> {
    let looks = std::mem::take(&mut club.looks);
    let looks = stock::with_clean_disc(base, |disc, dol| build(disc, dol, looks))?;
    let pack_name = format!("{name} looks");
    let index = looks
        .iter()
        .map(|(look, (character, files))| {
            let pictures: Vec<_> = files.keys().collect();
            (look, json!({"CharID":character,"Pictures":pictures}))
        })
        .collect::<BTreeMap<_, _>>();
    let mut files = Files::from([(
        "looks.json".to_owned(),
        encode_rio_matchup(json!({"Look Format":1,"Looks":index}))?.into_bytes(),
    )]);
    let count = looks.len();
    for (look, (_, pictures)) in looks {
        for (picture, png) in pictures {
            files.insert(format!("{look}/{picture}"), png);
        }
    }
    club.roster["Texture Pack"] = json!({"Name":pack_name,"SHA256":fingerprint(&files)});

    let parent = output.parent().ok_or("Choose a new folder.")?;
    let message = |e: std::io::Error| e.to_string();
    let stage = tempfile::Builder::new()
        .prefix(".rio-")
        .tempdir_in(parent)
        .map_err(message)?;
    let root = stage.path().join(&pack_name);
    fs::create_dir(&root).map_err(message)?;
    for (path, data) in &files {
        let target = root.join(path);
        fs::create_dir_all(target.parent().ok_or("Choose a new folder.")?).map_err(message)?;
        stock::save(&target, data)?;
    }
    stock::save(
        &stage.path().join(format!("{name}.json")),
        encode_rio_matchup(club.roster)?.as_bytes(),
    )?;
    stock::save(&stage.path().join("README.txt"), README.as_bytes())?;
    tournament::publish(stage.path(), output)?;
    Ok(Saved {
        path: output.to_owned(),
        looks: count,
        pictures: files.len() - 1,
    })
}

#[tauri::command]
pub(crate) async fn save_rio_club(app: AppHandle, club: Club) -> Result<Option<Saved>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let name = check(&club)?;
        if club.looks.is_empty() {
            let json = encode_rio_matchup(club.roster)?;
            let path = save_json_dialog(&app, json.as_bytes(), &format!("{name}.json"))?;
            return Ok(path.map(|path| Saved {
                path: path.into(),
                looks: 0,
                pictures: 0,
            }));
        }
        let Some(base) = original(&app)? else {
            return Ok(None);
        };
        let Some(dir) = destination(&app, "Choose a private folder for the roster and its looks")?
        else {
            return Ok(None);
        };
        let output = fresh(&dir, &format!("{name} for Rio"))?;
        write(club, &name, &base, &output).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn club(look: &str, character: usize) -> Club {
        let mut players = vec![json!({"CharID":2}); 9];
        players[0]["Look"] = json!(look);
        serde_json::from_value(json!({
            "roster":{"Roster Format":1,"Name":"Harbor: Lights","Players":players,"Bench":[{"CharID":15}]},
            "looks":{look:{"character":character,"art":{}}}
        }))
        .unwrap()
    }

    #[test]
    fn looks_are_safe_folder_names_of_the_right_character() {
        assert_eq!(check(&club("beacon-04f5", 2)).unwrap(), "Harbor_ Lights");
        assert!(check(&club("beacon-04f5", 3)).is_err());
        for name in [
            "",
            "nul",
            "../beacon-1",
            "a/b-1",
            "a\\b-1",
            "Beacon-1",
            "-beacon",
            "beacon-",
            "a.b-1",
        ] {
            assert!(check(&club(name, 2)).is_err(), "{name}");
        }
        let mut unused = club("beacon-04f5", 2);
        unused.roster["Players"][0] = json!({"CharID":2});
        assert!(check(&unused).is_err());
        let mut shared = club("beacon-04f5", 2);
        shared.roster["Players"][1]["Look"] = json!("beacon-04f5");
        assert!(check(&shared).is_err());
    }

    #[test]
    fn fingerprint_covers_names_and_content() {
        let one = |k: &str, v: &str| fingerprint(&Files::from([(k.into(), v.into())]));
        assert_ne!(one("ab", "c"), one("a", "bc"));
        assert_ne!(one("a", "b"), one("a", "c"));
        assert_eq!(one("a", "b"), one("a", "b"));
    }

    #[test]
    #[ignore = "needs a clean local USA ISO"]
    fn export_local() {
        let base = std::env::var_os("STOCK_ISO").unwrap();
        let disc = Disc::iso(Path::new(&base)).unwrap();
        let dol = Dol::new(disc.system("main.dol").unwrap()).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let output = dir.path().join("Harbor for Rio");
        // Paint one picture at a time, distant ones first. DK's distant pictures are also on the
        // close-up model, so painting only one view is refused and leaves nothing behind.
        // A close-up picture brings its distant copy along and is saved.
        let mut refused = 0;
        let saved = stock_pack::templates(&disc, &dol, 2)
            .unwrap()
            .into_iter()
            .filter(|(key, _)| key.ends_with(".png"))
            .find_map(|(key, png)| {
                use base64::Engine;
                let side = |i| u32::from_be_bytes(png[i..i + 4].try_into().unwrap()) as usize;
                let (w, h) = (side(16), side(20));
                let ink = [200].repeat(4 * w * h);
                let png = mssb_clone_core::custom_textures::rgba_png(w, h, &ink).unwrap();
                let encoded = base64::engine::general_purpose::STANDARD.encode(png);
                let mut input = club("beacon-04f5", 2);
                input.looks.get_mut("beacon-04f5").unwrap().art =
                    serde_json::from_value(json!({"individual":{key:encoded}})).unwrap();
                match write(input, "Harbor", Path::new(&base), &output) {
                    Ok(saved) => Some(saved),
                    Err(e) => {
                        assert!(e.starts_with("beacon-04f5: Conflicting artwork"), "{e}");
                        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
                        refused += 1;
                        None
                    }
                }
            })
            .unwrap();
        assert!(refused > 0);
        assert_eq!(saved.looks, 1);
        assert!(saved.pictures > 0);
        let roster: Value =
            serde_json::from_slice(&fs::read(output.join("Harbor.json")).unwrap()).unwrap();
        assert_eq!(roster["Texture Pack"]["Name"], "Harbor looks");
        let looks: Value =
            serde_json::from_slice(&fs::read(output.join("Harbor looks/looks.json")).unwrap())
                .unwrap();
        let picture = looks["Looks"]["beacon-04f5"]["Pictures"][0]
            .as_str()
            .unwrap();
        assert!(output
            .join("Harbor looks/beacon-04f5")
            .join(picture)
            .is_file());
    }
}
