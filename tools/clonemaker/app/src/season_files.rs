use crate::{
    rio_teams::save_json_dialog,
    tournament::{self, stock},
};
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

pub(crate) fn original(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    app.dialog()
        .file()
        .set_title("Select a clean USA Mario Superstar Baseball ISO")
        .add_filter("GameCube ISO", &["iso"])
        .blocking_pick_file()
        .map(|p| p.into_path().map_err(|e| e.to_string()))
        .transpose()
}

pub(crate) fn destination(app: &AppHandle, title: &str) -> Result<Option<PathBuf>, String> {
    app.dialog()
        .file()
        .set_title(title)
        .blocking_pick_folder()
        .map(|p| p.into_path().map_err(|e| e.to_string()))
        .transpose()
}

pub(crate) fn fresh(parent: &Path, stem: &str) -> Result<PathBuf, String> {
    for i in 1..=9999 {
        let name = if i == 1 {
            stem.to_owned()
        } else {
            format!("{stem} {i}")
        };
        let path = parent.join(name);
        match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(path),
            Err(e) => return Err(e.to_string()),
            Ok(_) => {}
        }
    }
    Err("Choose another folder for this export.".into())
}

#[tauri::command]
pub(crate) async fn build_stock_matchup(
    app: AppHandle,
    input: stock::Input,
) -> Result<Option<stock::Summary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(base) = original(&app)? else {
            return Ok(None);
        };
        let Some(dir) = destination(&app, "Choose a folder for the new local matchup")? else {
            return Ok(None);
        };
        let output = fresh(&dir, "League matchup")?;
        stock::write(input, &base, &output).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn install_stock_matchup(
    app: AppHandle,
    input: stock::Input,
) -> Result<Option<stock::Summary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(base) = original(&app)? else {
            return Ok(None);
        };
        let Some(dir) = destination(&app, "Select your Project Rio user folder with Rio closed")?
        else {
            return Ok(None);
        };
        stock::install(input, &base, &dir).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn stock_templates(
    app: AppHandle,
    character: usize,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(base) = original(&app)? else {
            return Ok(None);
        };
        let Some(dir) = destination(
            &app,
            "Choose a private folder for the original body templates",
        )?
        else {
            return Ok(None);
        };
        let output = fresh(&dir, &format!("League templates {character:02}"))?;
        tournament::export_stock_templates(&base, &output, character)?;
        Ok(Some(output.display().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn save_stock_art(app: AppHandle, json: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if json.len() > 128 * 1024 * 1024 {
            return Err("Select a smaller set of PNGs for the private backup.".into());
        }
        let value: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        // A game from rosters has no build, so the page saves its matchup.
        if value["format"] == "mssb-stock-matchup-v1" {
            if value["lineup"]["startMethod"] != "rosters" || !value["lineupSha256"].is_string() {
                return Err("Check the matchup file.".into());
            }
            return save_json_dialog(&app, json.as_bytes(), "Matchup.json");
        }
        if value["format"] == "mssb-league-designs-v1" {
            if !value["designs"].is_object()
                || value["matchup"]["format"] != "mssb-stock-matchup-v1"
            {
                return Err("Check the matchup and design file.".into());
            }
            return save_json_dialog(&app, json.as_bytes(), "Matchup.designs.json");
        }
        if value["format"] != "mssb-stock-art-v1" || !value["textures"].is_object() {
            return Err("Check the artwork backup format.".into());
        }
        save_json_dialog(&app, json.as_bytes(), "Private.league-art.json")
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn save_league_result(
    app: AppHandle,
    json: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if json.len() > 16 * 1024 * 1024 {
            return Err("Private game record exceeds 16 MiB.".into());
        }
        let value: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        let game = value["opening"]["GameID"].as_str().unwrap_or_default();
        let side = value["side"].as_str().unwrap_or_default();
        if !matches!(
            value["format"].as_str(),
            Some("mssb-private-result-v1" | "mssb-private-result-v2")
        ) || !matches!(side, "away" | "home")
            || game.is_empty()
            || game.len() > 13
            || !game.bytes().all(|b| b.is_ascii_hexdigit())
            || value["hud"]["GameID"] != game
            || value["report"]["GameID"] != game
        {
            return Err("Check the private game record.".into());
        }
        crate::rio_teams::save_document(
            &app,
            json.as_bytes(),
            &format!("Game-{game}-{side}.json"),
            "Private game record",
            "json",
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn save_draft_template(app: AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        crate::rio_teams::save_document(
            &app,
            include_bytes!("../docs/season-draft-template.csv"),
            "League-draft.csv",
            "Draft CSV",
            "csv",
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_never_reuses_a_folder() {
        let d = tempfile::tempdir().unwrap();
        let first = fresh(d.path(), "League matchup").unwrap();
        fs::create_dir(&first).unwrap();
        fs::write(d.path().join("League matchup 2"), "test").unwrap();
        assert_eq!(
            fresh(d.path(), "League matchup").unwrap(),
            d.path().join("League matchup 3")
        );
        assert!(first.is_dir());
    }
}

#[cfg(test)]
#[test]
#[ignore = "requires an original local ISO and the player overlay round-trip fixture"]
fn stock_profile_roundtrip() {
    use serde_json::Value;
    let base = PathBuf::from(std::env::var_os("STOCK_ISO").unwrap());
    let source = std::env::var_os("LEAGUE_INPUT").unwrap();
    let mut input: Value = serde_json::from_slice(&fs::read(source).unwrap()).unwrap();
    let scratch = tempfile::tempdir().unwrap();
    let root = scratch.path().canonicalize().unwrap();
    let export = root.join("export");
    let organizer = stock::write(
        serde_json::from_value(input.clone()).unwrap(),
        &base,
        &export,
    )
    .unwrap();
    assert_eq!(organizer.coverage.len(), 18);
    assert_eq!(
        organizer
            .coverage
            .iter()
            .filter(|p| p.character == 2)
            .count(),
        5
    );
    assert!(!organizer.warnings.iter().any(|w| w.contains("identical")));
    assert!(organizer.installation.is_none());
    let profile = root.join("test-profile");
    fs::create_dir(&profile).unwrap();
    for path in ["Config", "HudFiles", "TexturePacks"] {
        fs::create_dir(profile.join(path)).unwrap();
    }
    let hud_dir = profile.join("HudFiles");
    fs::write(hud_dir.join("hud.json"), b"previous").unwrap();
    input["expectedPackSha256"] = serde_json::json!(organizer.pack_sha256);
    input["expectedHudSha256"] = serde_json::json!(organizer.hud_sha256);
    let install = |data: &Value| {
        stock::install(
            serde_json::from_value(data.clone()).unwrap(),
            &base,
            &profile,
        )
    };
    let mut wrong = input.clone();
    wrong["expectedPackSha256"] = serde_json::json!("f".repeat(64));
    assert!(install(&wrong).is_err());
    assert_eq!(
        fs::read_dir(profile.join("TexturePacks")).unwrap().count(),
        0
    );
    assert_eq!(fs::read(hud_dir.join("hud.json")).unwrap(), b"previous");
    let peer = install(&input).unwrap();
    assert!(peer.installation.is_some());
    assert_eq!(peer.pack_sha256, organizer.pack_sha256);
    assert_eq!(peer.hud_sha256, organizer.hud_sha256);
    let verify = |lineup: &Value| {
        crate::season_reports::verify_installed(
            &profile,
            lineup,
            &peer.hud_sha256,
            &peer.pack_sha256,
        )
    };
    verify(&input["lineup"]).unwrap();
    let mut wrong_pair = input["lineup"].clone();
    let players = wrong_pair["away"]["players"].as_array_mut().unwrap();
    let first = players.iter().position(|p| p["sourceCharId"] == 2).unwrap();
    let last = players
        .iter()
        .rposition(|p| p["sourceCharId"] == 2)
        .unwrap();
    assert_ne!(first, last);
    let old = players[first]["playerId"].take();
    players[first]["playerId"] = players[last]["playerId"].take();
    players[last]["playerId"] = old;
    assert!(verify(&wrong_pair).is_err());
    let pack = Path::new("TexturePacks").join(&organizer.pack_name);
    assert_eq!(
        fs::read_dir(profile.join(&pack)).unwrap().count(),
        organizer.files + 1
    );
    for file in fs::read_dir(export.join(&pack)).unwrap() {
        let file = file.unwrap();
        assert_eq!(
            fs::read(file.path()).unwrap(),
            fs::read(profile.join(&pack).join(file.file_name())).unwrap()
        );
    }
    assert!(fs::read_dir(&hud_dir)
        .unwrap()
        .any(|entry| fs::read(entry.unwrap().path()).unwrap() == b"previous"));
    assert_eq!(
        fs::read(hud_dir.join("hud.json")).unwrap(),
        fs::read(export.join("HudFiles/hud.json")).unwrap()
    );
    assert_eq!(install(&input).unwrap().pack_sha256, peer.pack_sha256);
    let png = fs::read_dir(profile.join(&pack))
        .unwrap()
        .map(|e| e.unwrap().path())
        .find(|p| p.extension().is_some_and(|e| e == "png"))
        .unwrap();
    let bytes = fs::read(&png).unwrap();
    fs::write(&png, b"changed").unwrap();
    assert!(verify(&input["lineup"]).is_err());
    fs::write(&png, bytes).unwrap();
    fs::write(profile.join(&pack).join("pack.json"), b"changed").unwrap();
    assert!(verify(&input["lineup"]).is_err());
    assert!(install(&input).is_err());
    assert_eq!(
        fs::read(profile.join(&pack).join("pack.json")).unwrap(),
        b"changed"
    );
    println!(
        "Verified {} PNGs, pack {}, HUD {}",
        organizer.files, peer.pack_sha256, peer.hud_sha256
    );
}

#[cfg(test)]
#[test]
#[ignore = "requires a local ISO and the stock-roundtrip overlay fixture"]
fn stock_menu_profile_roundtrip() {
    use serde_json::{json, Value};
    let base = PathBuf::from(std::env::var_os("STOCK_ISO").unwrap());
    let source = std::env::var_os("LEAGUE_INPUT").unwrap();
    let mut input: Value = serde_json::from_slice(&fs::read(source).unwrap()).unwrap();
    let scratch = tempfile::tempdir().unwrap();
    let root = scratch.path().canonicalize().unwrap();
    let export = root.join("menu");
    input["lineup"]["startMethod"] = json!("menu");
    input["hud"] = Value::Null;
    let away = input["lineup"]["away"]["players"].as_array_mut().unwrap();
    let last = away.iter().rposition(|p| p["sourceCharId"] == 2).unwrap();
    for (i, p) in away.iter_mut().enumerate() {
        p["captain"] = json!(i == last);
    }
    away[0]["superstar"] = json!(true);
    let build = stock::write(
        serde_json::from_value(input.clone()).unwrap(),
        &base,
        &export,
    )
    .unwrap();
    assert!(!build.duplicate_looks);
    assert!(!export.join("HudFiles").exists());
    let file: Value =
        serde_json::from_slice(&fs::read(export.join("Matchup.json")).unwrap()).unwrap();
    assert!(file.get("hudSha256").is_none());
    assert_eq!(file["lineupSha256"], build.lineup_sha256);
    assert_eq!(file["lineup"], input["lineup"]);
    input["expectedPackSha256"] = file["packSha256"].clone();
    input["expectedLineupSha256"] = file["lineupSha256"].clone();
    let profile = root.join("profile");
    fs::create_dir(&profile).unwrap();
    for path in ["Config", "HudFiles", "TexturePacks"] {
        fs::create_dir(profile.join(path)).unwrap();
    }
    let existing = profile.join("HudFiles/hud.json");
    fs::write(&existing, b"unrelated").unwrap();
    let install = |data: &Value| {
        stock::install(
            serde_json::from_value(data.clone()).unwrap(),
            &base,
            &profile,
        )
    };
    let mut bad = input.clone();
    bad["expectedLineupSha256"] = json!("f".repeat(64));
    assert!(install(&bad).is_err());
    assert_eq!(
        fs::read_dir(profile.join("TexturePacks")).unwrap().count(),
        0
    );
    let peer = install(&input).unwrap();
    assert_eq!(build.pack_sha256, peer.pack_sha256);
    assert_eq!(build.lineup_sha256, peer.lineup_sha256);
    assert_eq!(fs::read(&existing).unwrap(), b"unrelated");
    assert_eq!(fs::read_dir(profile.join("HudFiles")).unwrap().count(), 1);
    let verify = |l: &Value| {
        crate::season_reports::verify_installed(&profile, l, &peer.lineup_sha256, &peer.pack_sha256)
    };
    verify(&input["lineup"]).unwrap();
    let mut changed = input["lineup"].clone();
    changed["away"]["players"][0]["superstar"] = json!(false);
    assert!(verify(&changed).is_err());
    assert_eq!(fs::read(&existing).unwrap(), b"unrelated");
    eprintln!(
        "Menu pilot: {} PNGs, pack {}, lineup {}, HUD untouched",
        peer.files, peer.pack_sha256, peer.lineup_sha256
    );
}
