//! Save one club as a Project Rio roster file (format 1, Rio 2.3.2), with the artwork of its players as
//! named uniforms. Rio 2.3.2 keeps the uniform keys but does not show uniforms. See docs/rio-rosters.md.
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

const UNIFORM_KEYS: [&str; 2] = ["Home Uniform", "Away Uniform"];
const README: &str = "Roster and uniforms for Project Rio, from Front Office\n\nIn Rio, select File, then Open User Folder. Close Rio. Copy the folders Rosters and Load from here\ninto that folder. Start Rio and select Rosters in the toolbar. The club is in the list.\n\nLoad/Uniforms has one folder for each uniform, sorted by character. The roster names them. A player\nwithout an away uniform wears the home uniform. Rio 2.3.2 keeps these names but does not show uniforms\nyet. Do not put the pictures in TexturePacks: every copy of a character would then ask for the same\nfiles. Use Build pack in Front Office for games you play with uniforms today.\n\nKeep the pictures private. They can contain parts of the game disc.\n";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Club {
    roster: Value,
    uniforms: BTreeMap<String, Uniform>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Uniform {
    character: usize,
    art: stock::Art,
}

type Files = BTreeMap<String, Vec<u8>>;
/// The pictures by character and uniform.
type Uniforms = BTreeMap<(usize, String), Files>;

#[derive(Serialize)]
pub(crate) struct Saved {
    path: PathBuf,
    uniforms: usize,
    pictures: usize,
}

/// A uniform name is a folder name on every system, and never a path.
fn uniform_name(name: &str) -> bool {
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
        for uniform in UNIFORM_KEYS.iter().filter_map(|key| p.get(key)) {
            let uniform = uniform.as_str().ok_or_else(bad)?;
            // Each uniform belongs to one player and to the character that wears it.
            if !uniform_name(uniform)
                || !used.insert(uniform)
                || club.uniforms.get(uniform).map(|u| json!(u.character))
                    != p.get("CharID").cloned()
            {
                return Err(bad());
            }
        }
    }
    if used.len() != club.uniforms.len()
        || club
            .uniforms
            .values()
            .any(|u| u.character >= stock::CHARACTERS.len())
    {
        return Err(bad());
    }
    Ok(safe_name(name))
}

fn build(disc: &Disc, dol: &Dol, uniforms: BTreeMap<String, Uniform>) -> Result<Uniforms, String> {
    let mut total = 0;
    uniforms
        .into_iter()
        .map(|(name, uniform)| {
            let art = stock::appearance(uniform.character, 0x10, uniform.art, &mut total)?;
            let files =
                stock_pack::build_look(disc, dol, &art).map_err(|e| format!("{name}: {e}"))?;
            Ok(((uniform.character, name), files))
        })
        .collect()
}

/// The same value as `GetChecksum` in the proposed `MSB_PlayerUniforms.cpp`: for each uniform the character,
/// the name, and each picture's name without its extension and its data. Each with its length first.
fn checksum(uniforms: &Uniforms) -> String {
    let mut hash = Sha256::new();
    let mut add = |field: &[u8]| {
        hash.update((field.len() as u64).to_be_bytes());
        hash.update(field);
    };
    for ((character, name), files) in uniforms {
        add(stock::CHARACTERS[*character].as_bytes());
        add(name.as_bytes());
        let pictures: BTreeMap<_, _> = files
            .iter()
            .map(|(file, data)| (file.trim_end_matches(".png"), data))
            .collect();
        for (picture, data) in pictures {
            add(picture.as_bytes());
            add(data);
        }
    }
    format!("{:x}", hash.finalize())
}

/// Lays the files out as in Rio's user folder.
fn write(mut club: Club, name: &str, base: &Path, output: &Path) -> Result<Saved, String> {
    let uniforms = std::mem::take(&mut club.uniforms);
    let uniforms = stock::with_clean_disc(base, |disc, dol| build(disc, dol, uniforms))?;
    club.roster["Texture Pack"] = json!({"Name":name,"SHA256":checksum(&uniforms)});

    let parent = output.parent().ok_or("Choose a new folder.")?;
    let message = |e: std::io::Error| e.to_string();
    let stage = tempfile::Builder::new()
        .prefix(".rio-")
        .tempdir_in(parent)
        .map_err(message)?;
    let pack = stage.path().join("Load/Uniforms").join(name);
    for ((character, uniform), files) in &uniforms {
        let dir = pack.join(stock::CHARACTERS[*character]).join(uniform);
        fs::create_dir_all(&dir).map_err(message)?;
        for (picture, data) in files {
            stock::save(&dir.join(picture), data)?;
        }
    }
    let rosters = stage.path().join("Rosters");
    fs::create_dir(&rosters).map_err(message)?;
    stock::save(
        &rosters.join(format!("{name}.json")),
        encode_rio_matchup(club.roster)?.as_bytes(),
    )?;
    stock::save(&stage.path().join("README.txt"), README.as_bytes())?;
    tournament::publish(stage.path(), output)?;
    Ok(Saved {
        path: output.to_owned(),
        uniforms: uniforms.len(),
        pictures: uniforms.values().map(BTreeMap::len).sum(),
    })
}

#[tauri::command]
pub(crate) async fn save_rio_club(app: AppHandle, club: Club) -> Result<Option<Saved>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let name = check(&club)?;
        if club.uniforms.is_empty() {
            let json = encode_rio_matchup(club.roster)?;
            let path = save_json_dialog(&app, json.as_bytes(), &format!("{name}.json"))?;
            return Ok(path.map(|path| Saved {
                path: path.into(),
                uniforms: 0,
                pictures: 0,
            }));
        }
        let Some(base) = original(&app)? else {
            return Ok(None);
        };
        let Some(dir) = destination(
            &app,
            "Choose a private folder for the roster and its uniforms",
        )?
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

    fn club(uniform: &str, character: usize) -> Club {
        let mut players = vec![json!({"CharID":2}); 9];
        players[0]["Home Uniform"] = json!(uniform);
        serde_json::from_value(json!({
            "roster":{"Roster Format":1,"Name":"Harbor: Lights","Players":players,"Bench":[{"CharID":15}]},
            "uniforms":{uniform:{"character":character,"art":{}}}
        }))
        .unwrap()
    }

    #[test]
    fn uniforms_are_safe_folder_names_of_the_right_character() {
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
        shared.roster["Players"][1]["Away Uniform"] = json!("beacon-04f5");
        assert!(check(&shared).is_err());
    }

    #[test]
    fn a_wrong_character_number_is_refused() {
        let mut odd = club("beacon-04f5", 99);
        odd.roster["Players"][0]["CharID"] = json!(99);
        assert!(check(&odd).is_err());
    }

    #[test]
    fn checksum_covers_names_and_content_in_the_order_of_the_client() {
        let one = |character: usize, uniform: &str, file: &str, data: &str| {
            let files = Files::from([(format!("tex1_{file}.png"), data.into())]);
            Uniforms::from([((character, uniform.to_owned()), files)])
        };
        let plain = checksum(&one(2, "a-1", "ab", "c"));
        assert_eq!(plain, checksum(&one(2, "a-1", "ab", "c")));
        for other in [
            one(3, "a-1", "ab", "c"),
            one(2, "a-2", "ab", "c"),
            one(2, "a-1", "a", "bc"),
            one(2, "a-1", "ab", "d"),
        ] {
            assert_ne!(plain, checksum(&other));
        }
        // The fields of two uniforms one after the other: DK (2) comes before Goomba (40).
        let mut bytes = Vec::new();
        for field in ["DK", "b-1", "tex1_x", "1", "Goomba", "a-1", "tex1_y", "2"] {
            bytes.extend((field.len() as u64).to_be_bytes());
            bytes.extend(field.as_bytes());
        }
        let mut both = one(40, "a-1", "y", "2");
        both.extend(one(2, "b-1", "x", "1"));
        assert_eq!(checksum(&both), format!("{:x}", Sha256::digest(bytes)));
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
                input.uniforms.get_mut("beacon-04f5").unwrap().art =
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
        assert_eq!(saved.uniforms, 1);
        assert!(saved.pictures > 0);
        let roster: Value =
            serde_json::from_slice(&fs::read(output.join("Rosters/Harbor.json")).unwrap()).unwrap();
        assert_eq!(roster["Texture Pack"]["Name"], "Harbor");
        let pictures = fs::read_dir(output.join("Load/Uniforms/Harbor/DK/beacon-04f5"))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(pictures.len(), saved.pictures);
        assert!(pictures
            .iter()
            .all(|p| p.starts_with("tex1_") && p.ends_with(".png")));
    }
}
