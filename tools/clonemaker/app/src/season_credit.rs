//! Local credit files for Stream Helper. Front Office signs one statement for each recorded official
//! Fast Reset game. Stream Helper reads the folder on the same computer. Nothing is sent.
use crate::{season_reports::safe_path, tournament::stock};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};

const FORMAT: &str = "mssb-desk-credit-v1";
const KEY: &str = "desk-credit.key";
/// Stream Helper refuses a larger credit file.
const LIMIT: usize = 4 * 1024 * 1024;
const FOLDER: &str = "Cannot use the private credit folder. Check that it is a normal folder that only you can open.";
const STATEMENT: &str = "This statement does not match the recorded game.";
const REPEAT: &str = "Credit already exists for this game with different evidence. Keep the first file and ask the organizer for a ruling.";
static WRITING: Mutex<()> = Mutex::new(());

fn hmac(key: &[u8; 32], message: &[u8]) -> String {
    let pad = |mask: u8| {
        let mut block = [mask; 64];
        for (b, k) in block.iter_mut().zip(key) {
            *b ^= k;
        }
        block
    };
    let inner = Sha256::new()
        .chain_update(pad(0x36))
        .chain_update(message)
        .finalize();
    let outer = Sha256::new()
        .chain_update(pad(0x5c))
        .chain_update(inner)
        .finalize();
    format!("{outer:x}")
}

fn sign(key: &[u8; 32], statement: &str) -> String {
    hmac(key, format!("{FORMAT}\n{statement}").as_bytes())
}

fn lower_hex(s: &str, len: usize) -> bool {
    s.len() == len
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn rio_id(s: &str) -> bool {
    (1..=13).contains(&s.len()) && !s.starts_with('0') && lower_hex(s, s.len())
}

fn canonical_uuid(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        uuid::Uuid::parse_str(s)
            .is_ok_and(|id| id.get_version_num() == 4 && id.hyphenated().to_string() == s)
    })
}

/// The page checks both results. Repeat the checks that need only the scheduled lineup.
fn check_statement(lineup: &Value, s: &Value) -> Result<String, String> {
    const KEYS: [&str; 10] = [
        "format",
        "creditId",
        "bookId",
        "scheduledGameId",
        "gameId",
        "hudSha256",
        "packSha256",
        "rehearsal",
        "finish",
        "report",
    ];
    let report = &s["report"];
    let id = s["gameId"].as_str().unwrap_or_default();
    let count = |v: &Value| v.as_u64().filter(|n| *n <= 65535);
    let ok = s
        .as_object()
        .is_some_and(|o| o.len() == KEYS.len() && KEYS.iter().all(|k| o.contains_key(*k)))
        && s["format"] == FORMAT
        && ["creditId", "bookId", "scheduledGameId"]
            .iter()
            .all(|k| canonical_uuid(&s[*k]))
        && rio_id(id)
        && lower_hex(s["packSha256"].as_str().unwrap_or_default(), 64)
        && s["rehearsal"] == false
        && (s["finish"] == "regulation" || (s["finish"] == "mercy" && lineup["mercy"] == true))
        && s["bookId"] == lineup["bookId"]
        && s["scheduledGameId"] == lineup["gameId"]
        && lineup["startGameId"] != id
        && report["GameID"] == id
        && report["Loaded from HUD"] == 1
        && report["Netplay"] == 1
        && report["Quitter Team"] == "None"
        && report["Version"] == lineup["version"]
        && report["TagSetID"] == lineup["tagSetId"]
        && report["StadiumID"] == lineup["stadium"]
        && [("Away", "away"), ("Home", "home")]
            .iter()
            .all(|(label, side)| {
                report[format!("{label} Player")] == lineup[*side]["player"]
                    && lineup[*side]["port"].as_u64().is_some_and(|p| p < 4)
                    && (0..9).all(|i| {
                        report["Character Game Stats"][format!("{label} Roster {i}")]["CharID"]
                            == lineup[*side]["players"][i]["character"]
                    })
            })
        && report["Character Game Stats"]
            .as_object()
            .is_some_and(|rows| rows.len() == 18)
        && report["Events"].as_array().is_some_and(|e| !e.is_empty())
        && count(&report["Away Score"])
            .zip(count(&report["Home Score"]))
            .is_some_and(|(a, h)| a != h);
    // An official Fast Reset lineup only. The digest is computed again from the lineup.
    if !ok || s["hudSha256"] != stock::official_start_digest(lineup)? {
        return Err(STATEMENT.into());
    }
    Ok(id.to_owned())
}

#[cfg(unix)]
fn private(path: &Path, mode: u32) -> bool {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    fs::symlink_metadata(path).is_ok_and(|m| {
        m.permissions().mode() & 0o777 == mode && m.uid() == rustix::process::geteuid().as_raw()
    })
}
#[cfg(not(unix))]
fn private(_: &Path, _: u32) -> bool {
    true
}

fn prepare(dir: &Path) -> Result<(), String> {
    if fs::symlink_metadata(dir).is_err() {
        #[allow(unused_mut)]
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        match builder.create(dir) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e.to_string()),
            _ => {}
        }
    }
    if !safe_path(dir, true) || !private(dir, 0o700) {
        return Err(FOLDER.into());
    }
    Ok(())
}

fn read(path: &Path) -> Result<String, String> {
    if !safe_path(path, false) || !private(path, 0o600) {
        return Err(FOLDER.into());
    }
    fs::read_to_string(path).map_err(|_| FOLDER.into())
}

/// Write a complete file under a new name. An existing file wins.
fn create(dir: &Path, name: &str, text: &str) -> Result<bool, String> {
    let mut tmp = tempfile::Builder::new()
        .prefix(".new-")
        .tempfile_in(dir)
        .map_err(|e| e.to_string())?;
    tmp.write_all(text.as_bytes())
        .and_then(|()| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    match tmp.persist_noclobber(dir.join(name)) {
        Ok(_) => Ok(true),
        Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(e.error.to_string()),
    }
}

fn load_key(dir: &Path) -> Result<[u8; 32], String> {
    let path = dir.join(KEY);
    if fs::symlink_metadata(&path).is_err() {
        // Two version 4 UUIDs hold 244 random bits from the operating system.
        let seed = [uuid::Uuid::new_v4(), uuid::Uuid::new_v4()];
        let key = Sha256::new()
            .chain_update(seed[0].as_bytes())
            .chain_update(seed[1].as_bytes())
            .finalize();
        create(dir, KEY, &format!("{key:x}"))?;
    }
    let text = read(&path)?;
    if !lower_hex(&text, 64) {
        return Err(
            "The credit key is damaged. Do not replace it while Stream Helper uses it.".into(),
        );
    }
    let mut key = [0; 32];
    for (i, b) in key.iter_mut().enumerate() {
        *b = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).map_err(|_| FOLDER)?;
    }
    Ok(key)
}

fn open_credit(key: &[u8; 32], path: &Path) -> Result<Value, String> {
    let damaged = || format!("Check the damaged credit file {}.", path.display());
    let doc: Value = serde_json::from_str(&read(path)?).map_err(|_| damaged())?;
    let statement = doc["statement"].as_str().ok_or_else(damaged)?;
    if doc["format"] != FORMAT || doc["hmacSha256"] != sign(key, statement) {
        return Err(damaged());
    }
    serde_json::from_str(statement).map_err(|_| damaged())
}

/// Returns the path and whether this call made the file. The first credit for a game stands.
fn write(dir: &Path, lineup: &Value, statement: Value) -> Result<(PathBuf, bool), String> {
    let _one = WRITING.lock().map_err(|_| FOLDER)?;
    let id = check_statement(lineup, &statement)?;
    let text = statement.to_string();
    prepare(dir)?;
    let key = load_key(dir)?;
    let name = format!("credit-{id}.json");
    let path = dir.join(&name);
    let doc = json!({"format":FORMAT,"statement":text,"hmacSha256":sign(&key, &text)}).to_string();
    if doc.len() > LIMIT {
        return Err("The game record is too large.".into());
    }
    // A restored older backup can offer the same game again, or another Rio game for the same schedule entry.
    for entry in fs::read_dir(dir).map_err(|_| FOLDER)? {
        let file = entry.map_err(|_| FOLDER)?.file_name();
        let file = file.to_string_lossy();
        if !file.starts_with("credit-") || !file.ends_with(".json") {
            continue;
        }
        let mut old = open_credit(&key, &dir.join(file.as_ref()))?;
        let same_file = file == name;
        if same_file || old["scheduledGameId"] == statement["scheduledGameId"] {
            old["creditId"] = statement["creditId"].clone();
            return if same_file && old == statement {
                Ok((path, false))
            } else {
                Err(REPEAT.into())
            };
        }
    }
    if !create(dir, &name, &doc)? {
        return Err(REPEAT.into());
    }
    Ok((path, true))
}

#[tauri::command]
pub(crate) async fn write_league_credit(
    app: AppHandle,
    lineup: Value,
    statement: Value,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // The self-test must never touch a real credit folder.
        let base = match app.state::<crate::selftest::Options>().scratch_dir()? {
            Some(dir) => dir.to_owned(),
            None => app.path().app_data_dir().map_err(|e| e.to_string())?,
        };
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        let dir = base.join("league-credit");
        let (path, created) = write(&dir, &lineup, statement)?;
        Ok(json!({"folder":dir.display().to_string(),"path":path.display().to_string(),"created":created}))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len() / 2)
            .map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).unwrap())
            .collect()
    }

    /// Made by selftest/credit-fixture.mjs with the page's own admission code.
    fn sample() -> (Value, Value) {
        let doc: Value =
            serde_json::from_str(include_str!("../selftest/credit-sample.json")).unwrap();
        (doc["lineup"].clone(), doc["statement"].clone())
    }

    fn folder() -> (tempfile::TempDir, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap().join("league-credit");
        (tmp, dir)
    }

    #[test]
    fn mac_matches_rfc_4231() {
        // Case 1 and 2 keys are shorter than a block, so zero padding to 32 bytes gives the same MAC.
        for (key, data, mac) in [
            (
                "0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b",
                b"Hi There".as_slice(),
                "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
            ),
            (
                "4a656665",
                b"what do ya want for nothing?".as_slice(),
                "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
            ),
        ] {
            let mut padded = [0; 32];
            let key = unhex(key);
            padded[..key.len()].copy_from_slice(&key);
            assert_eq!(hmac(&padded, data), mac);
        }
    }

    #[test]
    fn one_private_credit_per_game_even_after_a_restart() {
        let (lineup, statement) = sample();
        let (_tmp, dir) = folder();
        let (path, created) = write(&dir, &lineup, statement.clone()).unwrap();
        assert!(created);
        let first = fs::read(&path).unwrap();
        let key = load_key(&dir).unwrap();
        assert_eq!(open_credit(&key, &path).unwrap(), statement);
        #[cfg(unix)]
        assert!(private(&dir, 0o700) && private(&path, 0o600) && private(&dir.join(KEY), 0o600));
        // The same evidence after an older backup was restored has a new credit ID. The first file stands.
        let mut again = statement.clone();
        again["creditId"] = json!("11111111-1111-4111-8111-111111111111");
        assert_eq!(write(&dir, &lineup, again).unwrap(), (path.clone(), false));
        let mut other = statement.clone();
        other["report"]["Away Score"] = json!(7);
        assert_eq!(write(&dir, &lineup, other).unwrap_err(), REPEAT);
        let mut large = statement.clone();
        large["report"]["Large"] = json!("x".repeat(LIMIT));
        assert!(write(&dir, &lineup, large)
            .unwrap_err()
            .contains("too large"));
        // Another Rio game for the same scheduled game.
        let mut replay = statement.clone();
        replay["gameId"] = json!("abc123");
        replay["report"]["GameID"] = json!("abc123");
        assert_eq!(write(&dir, &lineup, replay).unwrap_err(), REPEAT);
        assert_eq!(fs::read(&path).unwrap(), first);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
    }

    #[test]
    fn a_changed_statement_writes_nothing() {
        let (lineup, statement) = sample();
        let (_tmp, dir) = folder();
        for (path, value) in [
            ("/rehearsal", json!(true)),
            ("/format", json!("mssb-desk-credit-v2")),
            ("/finish", json!("quit")),
            ("/finish", json!("mercy")),
            ("/creditId", json!("1")),
            ("/bookId", json!("11111111-1111-4111-8111-111111111111")),
            (
                "/scheduledGameId",
                json!("11111111-1111-4111-8111-111111111111"),
            ),
            ("/gameId", json!("../../x")),
            ("/gameId", lineup["startGameId"].clone()),
            ("/hudSha256", json!("c".repeat(64))),
            ("/packSha256", json!("C".repeat(64))),
            ("/report/GameID", json!("abc")),
            ("/report/Loaded from HUD", json!(0)),
            ("/report/Netplay", json!(0)),
            ("/report/TagSetID", json!(-1)),
            ("/report/Quitter Team", json!("Home")),
            ("/report/StadiumID", json!("Yoshi Park")),
            ("/report/Away Player", json!("CPU")),
            (
                "/report/Away Score",
                statement["report"]["Home Score"].clone(),
            ),
            ("/report/Events", json!([])),
            (
                "/report/Character Game Stats/Home Roster 4/CharID",
                json!("Mario"),
            ),
        ] {
            let mut bad = statement.clone();
            *bad.pointer_mut(path).unwrap() = value;
            assert_eq!(write(&dir, &lineup, bad).unwrap_err(), STATEMENT, "{path}");
        }
        let mut extra = statement.clone();
        extra["approved"] = json!(true);
        assert!(write(&dir, &lineup, extra).is_err());
        for (key, value) in [
            ("rehearsal", json!(true)),
            ("startMethod", json!("menu")),
            ("stadium", json!("Yoshi Park")),
            ("startGameId", json!("abcd")),
            ("starSkills", json!(false)),
        ] {
            let mut other = lineup.clone();
            other[key] = value;
            assert!(write(&dir, &other, statement.clone()).is_err(), "{key}");
        }
        assert!(!dir.exists());
    }

    #[test]
    fn tampered_or_open_files_stop_the_writer() {
        let (lineup, statement) = sample();
        let (_tmp, dir) = folder();
        let (path, _) = write(&dir, &lineup, statement.clone()).unwrap();
        let good = fs::read_to_string(&path).unwrap();
        for bad in [
            good.replace("regulation", "mercy"),
            good.replace("hmacSha256\":\"", "hmacSha256\":\"0"),
            "{}".into(),
        ] {
            assert_ne!(bad, good);
            fs::write(&path, bad).unwrap();
            assert!(write(&dir, &lineup, statement.clone())
                .unwrap_err()
                .contains("damaged"));
        }
        fs::write(&path, &good).unwrap();
        fs::write(dir.join(KEY), "short").unwrap();
        assert!(write(&dir, &lineup, statement.clone()).is_err());
        assert_eq!(fs::read_to_string(dir.join(KEY)).unwrap(), "short");
        #[cfg(unix)]
        {
            use std::os::unix::fs::{symlink, PermissionsExt};
            let (_tmp, open) = folder();
            write(&open, &lineup, statement.clone()).unwrap();
            fs::set_permissions(&open, fs::Permissions::from_mode(0o755)).unwrap();
            assert_eq!(
                write(&open, &lineup, statement.clone()).unwrap_err(),
                FOLDER
            );
            let (_tmp, linked) = folder();
            symlink(&open, &linked).unwrap();
            assert_eq!(write(&linked, &lineup, statement).unwrap_err(), FOLDER);
        }
    }

    /// Set CREDIT_SAMPLE to a file from selftest/credit-fixture.mjs and CREDIT_OUTPUT to a new folder.
    #[test]
    #[ignore = "writes the offline fixture for Stream Helper"]
    fn write_offline_fixture() {
        let env = |name| std::env::var_os(name).unwrap();
        let doc: Value = serde_json::from_slice(&fs::read(env("CREDIT_SAMPLE")).unwrap()).unwrap();
        let (_, created) = write(
            Path::new(&env("CREDIT_OUTPUT")),
            &doc["lineup"],
            doc["statement"].clone(),
        )
        .unwrap();
        assert!(created);
    }
}
