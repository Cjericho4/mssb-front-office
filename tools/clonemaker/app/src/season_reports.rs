use crate::rio_version;
use serde_json::Value;
use std::{
    fs::{self, File},
    io::Read,
    path::{Component, Path, PathBuf},
};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

const LIMIT: u64 = 16 * 1024 * 1024;
const FOLDER: &str =
    "Select the local Project Rio user folder. Avoid links and redirected folders.";
const CHANGED: &str =
    "Rio files changed during the check. Wait for a complete update and try again.";
const HUD: &str = "Cannot read a complete decoded HUD. Check the Rio user folder and try again.";
const REPORT: &str =
    "Cannot read a complete decoded report for this game. Wait for the final result.";

const OTHER_RIO: &str = "The HUD in this folder is from";

pub(crate) fn local_profile_path(path: &Path) -> bool {
    #[cfg(windows)]
    let disk = matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(),
        std::path::Prefix::Disk(_) | std::path::Prefix::VerbatimDisk(_)));
    #[cfg(not(windows))]
    let disk = true;
    disk && path.is_absolute() && path.components().all(|p| p != Component::ParentDir)
}

pub(crate) fn safe_path(path: &Path, directory: bool) -> bool {
    if !local_profile_path(path) {
        return false;
    }
    let parts: Vec<_> = path.ancestors().collect();
    for part in parts.into_iter().rev() {
        let Ok(meta) = fs::symlink_metadata(part) else {
            return false;
        };
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
            if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                return false;
            }
        }
        if part == path && !directory {
            if !meta.is_file() || meta.len() == 0 || meta.len() > LIMIT {
                return false;
            }
        } else if !meta.is_dir() {
            return false;
        }
    }
    true
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn open_read(path: &Path) -> Option<File> {
    use rustix::fs::{open, openat, Mode, OFlags};
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK;
    let mut dir = open("/", flags | OFlags::DIRECTORY, Mode::empty()).ok()?;
    for name in path.parent()?.strip_prefix("/").ok()?.iter() {
        dir = openat(&dir, name, flags | OFlags::DIRECTORY, Mode::empty()).ok()?;
    }
    Some(
        openat(&dir, path.file_name()?, flags, Mode::empty())
            .ok()?
            .into(),
    )
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn open_read(path: &Path) -> Option<File> {
    let mut options = File::options();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    options.open(path).ok()
}

pub(crate) fn read_file(path: &Path, error: &str) -> Result<Vec<u8>, String> {
    if !safe_path(path, false) {
        return Err(error.into());
    }
    let file = open_read(path).ok_or(error)?;
    let meta = file.metadata().map_err(|_| error)?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err(error.into());
    }
    let mut bytes = Vec::new();
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| error)?;
    if bytes.len() as u64 != meta.len() {
        return Err(CHANGED.into());
    }
    Ok(bytes)
}

fn find_report(root: &Path, id: &str) -> Result<PathBuf, String> {
    let dir = root.join("StatFiles").join("MarioSuperstarBaseball");
    if !safe_path(&dir, true) {
        return Err(REPORT.into());
    }
    let suffix = format!("_{id}.json");
    let mut found = None;
    for entry in fs::read_dir(dir).map_err(|_| REPORT)? {
        let entry = entry.map_err(|_| REPORT)?;
        let filename = entry.file_name();
        let name = filename.to_string_lossy();
        if name.starts_with("decoded.")
            && name.ends_with(&suffix)
            && name.len() > "decoded.".len() + suffix.len()
        {
            if found.is_some() {
                return Err("More than one decoded report matches this game. Review the files before importing.".into());
            }
            found = Some(entry.path());
        }
    }
    found.ok_or_else(|| REPORT.into())
}

fn read_game(root: &Path, finished: bool) -> Result<Value, String> {
    if !safe_path(root, true) {
        return Err(FOLDER.into());
    }
    let path = root.join("HudFiles").join("decoded.hud.json");
    let bytes = read_file(&path, HUD)?;
    let hud: Value = serde_json::from_slice(&bytes).map_err(|_| HUD)?;
    let id = hud["GameID"]
        .as_str()
        .filter(|s| {
            (1..=13).contains(&s.len())
                && !s.starts_with('0')
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
        .ok_or(HUD)?;
    if !hud["Away Roster 0"]["CharID"].is_string() {
        return Err(HUD.into());
    }
    rio_version::check(OTHER_RIO, &hud["Version"])?;
    let report = if finished {
        let report_path = find_report(root, id)?;
        let raw = read_file(&report_path, REPORT)?;
        let doc: Value = serde_json::from_slice(&raw).map_err(|_| REPORT)?;
        if doc["Version"] != hud["Version"] {
            return Err("The report and the HUD are from different Rio versions. Use the two files of one game.".into());
        }
        if doc["GameID"] != id || doc["Quitter Team"] != "None" {
            return Err("Check the game ID. A quit game cannot be recorded.".into());
        }
        let last = doc["Events"]
            .as_array()
            .and_then(|e| e.last())
            .and_then(|e| e["Event Num"].as_u64())
            .ok_or(REPORT)?;
        if hud["Event Num"] != format!("{last}b") {
            return Err("The HUD does not match the last completed play.".into());
        }
        if find_report(root, id)? != report_path || read_file(&report_path, REPORT)? != raw {
            return Err(CHANGED.into());
        }
        doc
    } else {
        Value::Null
    };
    if read_file(&path, HUD)? != bytes {
        return Err(CHANGED.into());
    }
    Ok(Value::Object(
        [("hud".into(), hud), ("report".into(), report)]
            .into_iter()
            .collect(),
    ))
}

fn report_present(root: &Path, live_id: &str) -> Result<bool, String> {
    let dir = root.join("StatFiles").join("MarioSuperstarBaseball");
    if !dir.try_exists().map_err(|_| REPORT)? {
        return Ok(false);
    }
    if !safe_path(&dir, true) {
        return Err(REPORT.into());
    }
    let suffix = format!("_{live_id}.json");
    for file in fs::read_dir(&dir).map_err(|_| REPORT)? {
        let entry = file.map_err(|_| REPORT)?;
        if entry.file_name().to_string_lossy().ends_with(&suffix) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn runner_slots(hud: &Value, batting: &Value, batter: u64) -> Option<[i8; 3]> {
    let mut slots = [-1; 3];
    let mut used = 1u16 << batter;
    for (i, key) in ["Runner 1B", "Runner 2B", "Runner 3B"].iter().enumerate() {
        let runner = &hud[*key];
        if runner.is_null() {
            continue;
        }
        let slot = runner["Runner Roster Loc"].as_u64()?;
        if slot > 8
            || used & (1 << slot) != 0
            || runner["Runner Initial Base"] != i + 1
            || runner["Runner Char Id"].as_str()? != batting[slot as usize]["character"].as_str()?
        {
            return None;
        }
        used |= 1 << slot;
        slots[i] = slot as i8;
    }
    Some(slots)
}

fn project_frame(hud: &Value, lineup: &Value, live_id: &str) -> Option<Value> {
    let half = hud["Half Inning"].as_u64()?;
    let inning = hud["Inning"].as_u64()?;
    let batter = hud["Batter Roster Loc"].as_u64()?;
    let pitcher = hud["Pitcher Roster Loc"].as_u64()?;
    let event = hud["Event Num"].as_str()?;
    let number = event.strip_suffix(['a', 'b'])?;
    if hud["GameID"] != live_id
        || hud["Version"] != lineup["version"]
        || hud["Innings Selected"] != 9
        || hud["StadiumID"].as_str()? != lineup["stadium"].as_str()?
        || hud["TagSetID"].as_i64()? != lineup["tagSetId"].as_i64()?
        || hud["Loaded from HUD"] != u8::from(lineup.get("startMethod").is_none())
        || hud["Star Skills On"] != u8::from(lineup["starSkills"].as_bool()?)
        || hud["Mercy On"] != u8::from(lineup["mercy"].as_bool()?)
        || half > 1
        || !(1..=255).contains(&inning)
        || batter > 8
        || pitcher > 8
        || number.is_empty()
        || number.len() > 5
        || !number.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let mut diamond = None;
    // Released Rio versions write no player IDs. If one row has an ID, all 18 must fit the lineup.
    let mut ids = None;
    for (team, (key, label)) in [("away", "Away"), ("home", "Home")].iter().enumerate() {
        let side = &lineup[*key];
        let port = if side["player"] == "CPU" {
            5
        } else {
            side["port"].as_u64()?
        };
        if hud[format!("{label} Player")].as_str()? != side["player"].as_str()?
            || hud[format!("{label} Port")] != port
            || side["players"].as_array()?.len() != 9
        {
            return None;
        }
        let mut occupied = 0u16;
        for i in 0..9 {
            let row = &hud[format!("{label} Roster {i}")];
            let player = &side["players"][i];
            if row["Team"] != ["0", "1"][team]
                || row["RosterID"] != i
                || row["CharID"].as_str()? != player["character"].as_str()?
                || row["Batting Hand"].as_str()? != player["battingHand"].as_str()?
                || row["Fielding Hand"].as_str()? != player["fieldingHand"].as_str()?
                || row["Captain"] != u8::from(player["captain"].as_bool()?)
                || row["Superstar"] != u8::from(player["superstar"].as_bool()?)
            {
                return None;
            }
            let id = row.get("Player ID");
            if *ids.get_or_insert(id.is_some()) != id.is_some() {
                return None;
            }
            if let Some(id) = id {
                if !id
                    .as_str()?
                    .eq_ignore_ascii_case(player["playerId"].as_str()?)
                {
                    return None;
                }
            }
            let position = row["Fielding Position"].as_str()?;
            let index = ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"]
                .iter()
                .position(|v| *v == position)?;
            occupied |= 1 << index;
            if index == 0 && team != half as usize {
                diamond = Some(i);
            }
        }
        if occupied != 511 {
            return None;
        }
    }
    // The private test build, which calls itself 2.3.0, always writes them.
    let test_build = lineup["startMethod"] == "rosters" && lineup["version"] == "2.3.0";
    if test_build && ids != Some(true) {
        return None;
    }
    let batting = &lineup[["away", "home"][half as usize]]["players"];
    Some(
        serde_json::json!({"runners":runner_slots(hud, batting, batter),"game":live_id,"event":event,"inning":inning,"half":half,
        "batter":batter,"pitcher":pitcher,"diamond":diamond?,
        "away":hud["Away Score"].as_u64()?,"home":hud["Home Score"].as_u64()?}),
    )
}

pub(crate) fn label_frame(root: &Path, lineup: &Value, live_id: &str) -> Result<Value, String> {
    let data = read_game(root, false)?;
    rio_version::check_same(lineup, &data["hud"])?;
    let frame = project_frame(&data["hud"], lineup, live_id)
        .ok_or("The active Rio game differs from the verified lineup.")?;
    if report_present(root, live_id)? {
        return Err("A final or quit file exists. Stop the live labels.".into());
    }
    Ok(frame)
}

#[tauri::command]
pub(crate) async fn read_rio_game(app: AppHandle, finished: bool) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .set_title("Select the Project Rio user folder")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let root = selected.into_path().map_err(|_| FOLDER)?;
        read_game(&root, finished).map(Some)
    })
    .await
    .map_err(|_| "Could not complete the local Rio check.".to_string())?
}

use sha2::{Digest, Sha256};
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

#[derive(Default)]
pub(crate) struct StartWatch(Arc<AtomicU64>);

pub(crate) struct VerifiedPack {
    lineup: Value,
    expected_pack: String,
    // Rio can consume the starting HUD before the opening is captured.
    hud: String,
}

/// Rio makes these folders at every start, also before the first game. A game from rosters has no
/// pack in the folder that would show a wrong choice.
fn check_rio_folder(root: &Path) -> Result<(), String> {
    let missing: Vec<_> = ["Config", "HudFiles", "StatFiles"]
        .into_iter()
        .filter(|name| !safe_path(&root.join(name), true))
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    Err(format!(
        "This is not the user folder of Project Rio. Missing: {}. Start Rio once, select File → Open User Folder there, and choose that folder.",
        missing.join(", ")
    ))
}

/// The page and this check must have the same confirmed lineup.
fn verify_lineup(lineup: &Value, expected: &str) -> Result<(), String> {
    let bytes = crate::tournament::encode_rio_matchup(lineup.clone())?;
    if format!("{:x}", Sha256::digest(bytes)) != expected {
        return Err(MISMATCH.into());
    }
    Ok(())
}

pub(crate) fn verify_installed(
    root: &Path,
    lineup: &Value,
    expected_reference: &str,
    expected_pack: &str,
) -> Result<VerifiedPack, String> {
    let hud = match lineup.get("startMethod") {
        Some(method) if method == "menu" => {
            verify_lineup(lineup, expected_reference)?;
            Vec::new()
        }
        Some(_) => return Err(MISMATCH.into()),
        None => {
            let bytes = read_file(&root.join("HudFiles/hud.json"), MISMATCH)?;
            if format!("{:x}", Sha256::digest(&bytes)) != expected_reference {
                return Err(MISMATCH.into());
            }
            bytes
        }
    };
    let verified = VerifiedPack {
        lineup: lineup.clone(),
        expected_pack: expected_pack.to_owned(),
        hud: String::from_utf8(hud).map_err(|_| MISMATCH)?,
    };
    verified.check(root)?;
    Ok(verified)
}

const MISMATCH: &str = "The installed files differ from the confirmed matchup. Check the selected Rio folder, pack and start method before play.";

impl VerifiedPack {
    fn check(&self, root: &Path) -> Result<(), String> {
        use crate::tournament::{encode_rio_matchup, stock::fingerprint};
        let expected_pack = self.expected_pack.as_str();
        if expected_pack.len() != 64 || !expected_pack.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(MISMATCH.into());
        }
        let name = format!("League {}", &expected_pack[..16]);
        let dir = root.join("TexturePacks").join(&name);
        if !safe_path(&dir, true) {
            return Err(MISMATCH.into());
        }
        let meta = encode_rio_matchup(
            serde_json::json!({"name":name,"game":"baseball","category":"character"}),
        )?;
        if read_file(&dir.join("pack.json"), MISMATCH)? != meta.as_bytes() {
            return Err(MISMATCH.into());
        }
        let mut files = std::collections::BTreeMap::new();
        let mut left = 512 * 1024 * 1024usize;
        for e in fs::read_dir(&dir).map_err(|_| MISMATCH)? {
            let e = e.map_err(|_| MISMATCH)?;
            let key = e.file_name().into_string().map_err(|_| MISMATCH)?;
            if key == "pack.json" {
                continue;
            }
            if !(key.starts_with("tex1_") && key.ends_with(".png")) || files.len() >= 4096 {
                return Err(MISMATCH.into());
            }
            let data = read_file(&e.path(), MISMATCH)?;
            left = left.checked_sub(data.len()).ok_or(MISMATCH)?;
            if files.insert(key, data).is_some() {
                return Err(MISMATCH.into());
            }
        }
        if files.is_empty() || fingerprint(&self.lineup, &self.hud, &files)? != expected_pack {
            return Err(MISMATCH.into());
        }
        Ok(())
    }

    /// Check the saved code and active pack. A change can follow the first check.
    fn check_settings(&self, root: &Path) -> Result<(), String> {
        crate::tournament::stock::hook::preflight(
            root,
            &format!("League {}", &self.expected_pack[..16]),
            self.lineup["rehearsal"] == true,
        )
    }

    fn capture(
        &self,
        armed: Armed,
        serial: &AtomicU64,
        ticket: u64,
        timeout: Duration,
    ) -> Result<Option<Value>, String> {
        let Some(opening) = armed.capture(serial, ticket, timeout)? else {
            return Ok(None);
        };
        let checked = self
            .check(&armed.root)
            .and_then(|()| self.check_settings(&armed.root));
        if serial.load(Ordering::Acquire) != ticket {
            return Ok(None);
        }
        checked?;
        Ok(Some(opening))
    }
}

struct Armed {
    root: PathBuf,
    previous: Option<String>,
}

impl Armed {
    fn new(root: PathBuf, expected: Option<&str>) -> Result<Self, String> {
        if !safe_path(&root, true) {
            return Err(FOLDER.into());
        }
        let dir = root.join("HudFiles");
        let mismatch = "Install the matching starting HUD in this Rio folder. Start watching before the first pitch.";
        if let Some(hash) = expected {
            let start = read_file(&dir.join("hud.json"), mismatch)?;
            if format!("{:x}", Sha256::digest(start)) != hash {
                return Err(mismatch.into());
            }
        }
        let previous = match fs::symlink_metadata(dir.join("decoded.hud.json")) {
            Ok(_) => Some(
                read_game(&root, false)?["hud"]["GameID"]
                    .as_str()
                    .ok_or(HUD)?
                    .to_owned(),
            ),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(HUD.into()),
        };
        Ok(Self { root, previous })
    }

    fn capture(
        &self,
        serial: &AtomicU64,
        ticket: u64,
        timeout: Duration,
    ) -> Result<Option<Value>, String> {
        let deadline = Instant::now() + timeout;
        while serial.load(Ordering::Acquire) == ticket {
            if Instant::now() >= deadline {
                return Err(
                    "No new first pitch in 15 minutes. Check the folder and try again.".into(),
                );
            }
            // Rio removes and recreates the decoded HUD twice per play.
            let read = read_game(&self.root, false);
            // Waiting does not help here. Every later event comes from the same Rio.
            if let Err(e) = &read {
                if e.starts_with(OTHER_RIO) {
                    return Err(e.clone());
                }
            }
            if let Ok(data) = read {
                let hud = &data["hud"];
                if hud["GameID"].as_str() != self.previous.as_deref() {
                    if hud["Event Num"] != "0a" {
                        return Err("Missed the opening event. Keep the game separate for review. Do not substitute a later play.".into());
                    }
                    if serial.load(Ordering::Acquire) == ticket {
                        return Ok(Some(data));
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        Ok(None)
    }
}

#[tauri::command]
pub(crate) fn cancel_rio_watch(watch: tauri::State<'_, StartWatch>) {
    watch.0.fetch_add(1, Ordering::AcqRel);
}

#[tauri::command]
pub(crate) async fn watch_rio_start(
    app: AppHandle,
    watch: tauri::State<'_, StartWatch>,
    hud_sha256: Option<String>,
    lineup_sha256: Option<String>,
    on_ready: tauri::ipc::Channel<bool>,
    pack_sha256: Option<String>,
    lineup: Value,
) -> Result<Option<Value>, String> {
    let serial = watch.0.clone();
    let ticket = serial.fetch_add(1, Ordering::AcqRel).wrapping_add(1);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .set_title("Watch for the first pitch in the Project Rio user folder")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let rosters = lineup["startMethod"] == "rosters";
        let reference = match (lineup.get("startMethod"), &lineup_sha256, &hud_sha256) {
            (Some(method), Some(hash), None) if method == "menu" || rosters => hash,
            (None, None, Some(hash)) => hash,
            _ => return Err("Match the verification file to the game start method.".into()),
        };
        let armed = Armed::new(
            selected.into_path().map_err(|_| FOLDER)?,
            hud_sha256.as_deref(),
        )?;
        // Rio takes a game from rosters from its own files. Front Office installs nothing for it.
        let verified = match (rosters, &pack_sha256) {
            (true, None) => {
                check_rio_folder(&armed.root)?;
                verify_lineup(&lineup, reference)?;
                None
            }
            (false, Some(pack)) => {
                let verified = verify_installed(&armed.root, &lineup, reference, pack)?;
                verified.check_settings(&armed.root)?;
                Some(verified)
            }
            _ => return Err("Match the verification file to the game start method.".into()),
        };
        if serial.load(Ordering::Acquire) != ticket {
            return Ok(None);
        }
        on_ready
            .send(true)
            .map_err(|_| "Could not confirm the watch.".to_string())?;
        let timeout = Duration::from_secs(900);
        match verified {
            Some(verified) => verified.capture(armed, &serial, ticket, timeout),
            None => armed.capture(&serial, ticket, timeout),
        }
    })
    .await
    .map_err(|_| "Could not watch the local Rio start.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::TempDir;

    fn pair() -> (Value, Value) {
        use serde_json::json;
        let mut hud = json!({"GameID":"abc","Event Num":"47a","Half Inning":1,"Inning":3,
            "Innings Selected":9,"Loaded from HUD":1,"Star Skills On":1,"Mercy On":0,"TagSetID":-1,"StadiumID":"DK Jungle",
            "Version":"2.3.0","Away Port":0,"Home Port":5,"Away Player":"Summit","Home Player":"CPU",
            "Pitcher Roster Loc":5,"Batter Roster Loc":2,"Away Score":0,"Home Score":6});
        let p = json!({"character":"DK","battingHand":"Right","fieldingHand":"Left","captain":false,"superstar":false});
        let lineup = json!({"away":{"player":"Summit","port":0,"players":vec![p.clone();9]},"home":{"player":"CPU","port":5,"players":vec![p;9]},
            "version":"2.3.0","starSkills":true,"mercy":false,"tagSetId":-1,"stadium":"DK Jungle"});
        for (team, label) in ["Away", "Home"].iter().enumerate() {
            for (slot, pos) in ["P", "C", "1B", "2B", "3B", "SS", "LF", "CF", "RF"]
                .iter()
                .enumerate()
            {
                hud[format!("{label} Roster {slot}")] = json!({"Team":team.to_string(),"RosterID":slot,"CharID":"DK",
                    "Fielding Position":pos,"Fielding Hand":"Left","Batting Hand":"Right","Captain":0,"Superstar":0,
                    "Account":"not-for-the-browser"});
            }
        }
        (hud, lineup)
    }

    #[test]
    fn a_game_from_rosters_needs_a_real_rio_folder_but_no_earlier_game() {
        let tmp = TempDir::new().unwrap();
        // macOS reaches its temporary folder through a link, and links are refused.
        let dir = tmp.path().canonicalize().unwrap();
        let error = check_rio_folder(&dir).unwrap_err();
        assert!(error.contains("Missing: Config, HudFiles, StatFiles"));
        // A plain Dolphin has a Config folder too.
        fs::create_dir(dir.join("Config")).unwrap();
        fs::write(dir.join("StatFiles"), "").unwrap();
        fs::create_dir(dir.join("HudFiles")).unwrap();
        assert!(check_rio_folder(&dir)
            .unwrap_err()
            .contains("Missing: StatFiles."));
        fs::remove_file(dir.join("StatFiles")).unwrap();
        fs::create_dir(dir.join("StatFiles")).unwrap();
        assert!(check_rio_folder(&dir).is_ok());
        assert!(Armed::new(dir, None).unwrap().previous.is_none());
    }

    #[test]
    fn a_game_from_rosters_is_new_and_has_every_player_id_or_none() {
        let (mut hud, mut lineup) = pair();
        for (key, label) in [("away", "Away"), ("home", "Home")] {
            for i in 0..9 {
                let id = format!("{key}-{i}");
                lineup[key]["players"][i]["playerId"] = json!(id);
                hud[format!("{label} Roster {i}")]["Player ID"] = json!(id);
            }
        }
        lineup["startMethod"] = json!("rosters");
        assert!(project_frame(&hud, &lineup, "abc").is_none());
        hud["Loaded from HUD"] = json!(0);
        assert!(project_frame(&hud, &lineup, "abc").is_some());
        let mut released = lineup.clone();
        released["version"] = json!("2.3.2");
        assert!(project_frame(&hud, &released, "abc").is_none());
        for label in ["Away", "Home"] {
            for i in 0..9 {
                hud[format!("{label} Roster {i}")]
                    .as_object_mut()
                    .unwrap()
                    .remove("Player ID");
            }
        }
        assert!(project_frame(&hud, &lineup, "abc").is_none());
        // The released Rio 2.3.2 writes none. All or none is still the rule there.
        let mut quick = hud.clone();
        quick["Version"] = json!("2.3.2");
        assert!(project_frame(&quick, &released, "abc").is_some());
        assert!(project_frame(&quick, &lineup, "abc").is_none());
        quick["Home Roster 3"]["Player ID"] = json!("home-3");
        assert!(project_frame(&quick, &released, "abc").is_none());
        lineup["startMethod"] = json!("menu");
        assert!(project_frame(&hud, &lineup, "abc").is_some());
        let bytes = crate::tournament::encode_rio_matchup(lineup.clone()).unwrap();
        let hash = format!("{:x}", Sha256::digest(bytes));
        assert!(verify_lineup(&lineup, &hash).is_ok());
        lineup["mercy"] = json!(true);
        assert!(verify_lineup(&lineup, &hash).is_err());
    }

    #[test]
    fn runner_projection_uses_the_batting_club_and_clears_unsafe_labels() {
        use serde_json::json;
        let (mut hud, mut lineup) = pair();
        hud["Batter Roster Loc"] = json!(3);
        hud["Event Num"] = json!("54a");
        for (base, slot) in [(1, 2), (2, 1), (3, 0)] {
            hud[format!("Runner {base}B")] = json!({
                "Runner Initial Base":base, "Runner Roster Loc":slot, "Runner Char Id":"DK"
            });
        }
        lineup["away"]["players"][0]["character"] = json!("Boo");
        hud["Away Roster 0"]["CharID"] = json!("Boo");
        let runners = |hud: &Value| project_frame(hud, &lineup, "abc").unwrap()["runners"].clone();
        assert_eq!(runners(&hud), json!([2, 1, 0]));
        hud["Half Inning"] = json!(0);
        assert!(runners(&hud).is_null());
        hud["Runner 3B"]["Runner Char Id"] = json!("Boo");
        assert_eq!(runners(&hud), json!([2, 1, 0]));
        hud["Runner 3B"] = Value::Null;
        assert_eq!(runners(&hud), json!([2, 1, -1]));
        for invalid in [
            json!(2),
            json!(3),
            json!(9),
            json!(-1),
            json!(false),
            json!("1"),
            Value::Null,
        ] {
            hud["Runner 2B"]["Runner Roster Loc"] = invalid;
            assert!(runners(&hud).is_null());
        }
        hud["Runner 2B"]["Runner Roster Loc"] = json!(1);
        hud["Runner 2B"]["Runner Initial Base"] = json!(3);
        assert!(runners(&hud).is_null());
    }

    #[test]
    fn live_projection_needs_all_player_ids_or_none() {
        let (mut hud, mut lineup) = pair();
        for (key, label) in [("away", "Away"), ("home", "Home")] {
            for i in 0..9 {
                lineup[key]["players"][i]["playerId"] = json!(format!("{key}-{i}"));
            }
            assert!(project_frame(&hud, &lineup, "abc").is_some() == (key == "away"));
            for i in 0..9 {
                hud[format!("{label} Roster {i}")]["Player ID"] =
                    json!(format!("{key}-{i}").to_uppercase());
            }
        }
        assert!(project_frame(&hud, &lineup, "abc").is_some());
        let swapped = {
            let mut hud = hud.clone();
            hud["Home Roster 2"]["Player ID"] = json!("home-3");
            hud["Home Roster 3"]["Player ID"] = json!("home-2");
            hud
        };
        assert!(project_frame(&swapped, &lineup, "abc").is_none());
        for wrong in [Value::Null, json!(3), json!("")] {
            let mut hud = hud.clone();
            hud["Away Roster 4"]["Player ID"] = wrong;
            assert!(project_frame(&hud, &lineup, "abc").is_none());
        }
        let row = hud["Home Roster 8"].as_object_mut().unwrap();
        row.remove("Player ID");
        assert!(project_frame(&hud, &lineup, "abc").is_none());
    }

    #[test]
    fn live_projection_uses_the_direct_slot_during_pitcher_change() {
        use serde_json::json;
        let (mut hud, lineup) = pair();
        let frame = project_frame(&hud, &lineup, "abc").unwrap();
        assert_eq!(
            frame,
            json!({"runners":[-1,-1,-1],"game":"abc","event":"47a","inning":3,"half":1,"batter":2,"pitcher":5,"diamond":0,"away":0,"home":6})
        );
        assert!(project_frame(&hud, &lineup, "cde").is_none());
        hud["Away Roster 0"]["Fielding Position"] = json!("SS");
        assert!(project_frame(&hud, &lineup, "abc").is_none());
        hud["Away Roster 5"]["Fielding Position"] = json!("P");
        hud["Event Num"] = json!("47b");
        assert_eq!(project_frame(&hud, &lineup, "abc").unwrap()["diamond"], 5);
        hud["Away Roster 5"]["CharID"] = json!("Boo");
        assert!(project_frame(&hud, &lineup, "abc").is_none());
    }

    #[test]
    fn stop_labels_on_matching_report_even_for_a_walkoff() {
        let (hud, lineup) = pair();
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let path = root.join("HudFiles");
        fs::create_dir_all(&path).unwrap();
        fs::write(path.join("decoded.hud.json"), hud.to_string()).unwrap();
        assert!(label_frame(&root, &lineup, "abc").is_ok());
        let dir = root.join("StatFiles/MarioSuperstarBaseball");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("decoded.Old_dab.json"), "{}").unwrap();
        assert!(label_frame(&root, &lineup, "abc").is_ok());
        fs::write(dir.join("decoded.Sample_abc.json"), "").unwrap();
        assert!(label_frame(&root, &lineup, "abc").is_err());
    }

    fn fixture() -> (TempDir, PathBuf, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let hud = root.join("HudFiles/decoded.hud.json");
        let report = root.join(
            "StatFiles/MarioSuperstarBaseball/decoded.20261222T074127_A-Vs-B_e487fa36872f0.json",
        );
        fs::create_dir_all(hud.parent().unwrap()).unwrap();
        fs::create_dir_all(report.parent().unwrap()).unwrap();
        fs::write(&hud,json!({"GameID":"e487fa36872f0","Version":"2.3.0","Event Num":"184b","Away Roster 0":{"CharID":"DK"}}).to_string()).unwrap();
        fs::write(&report,json!({"GameID":"e487fa36872f0","Version":"2.3.0","Quitter Team":"None","Events":[{"Event Num":184}]}).to_string()).unwrap();
        (tmp, root, hud, report)
    }

    #[cfg(windows)]
    #[test]
    fn only_windows_disk_paths_can_install_and_watch() {
        for valid in [r"C:\Rio", r"\\?\C:\Rio"] {
            assert!(local_profile_path(Path::new(valid)));
        }
        for invalid in [
            r"\\server\share\Rio",
            r"\\?\UNC\server\share\Rio",
            r"C:Rio",
            r"C:\Rio\..\other",
        ] {
            assert!(!local_profile_path(Path::new(invalid)));
        }
    }

    #[test]
    fn opening_rechecks_pack_after_ready_without_rereading_resume_hud() {
        use crate::tournament::{encode_rio_matchup, stock::fingerprint};
        let (_tmp, root, decoded, _) = fixture();
        let serial = AtomicU64::new(0);
        let lineup = json!({"gameId":"league"});
        let hud = "{}";
        let reference = format!("{:x}", Sha256::digest(hud));
        let key = "tex1_slot.png";
        let files = std::collections::BTreeMap::from([(key.to_owned(), vec![1, 2, 3])]);
        let expected = fingerprint(&lineup, hud, &files).unwrap();
        let name = format!("League {}", &expected[..16]);
        let dir = root.join("TexturePacks").join(&name);
        fs::create_dir_all(&dir).unwrap();
        let meta =
            encode_rio_matchup(json!({"name":name,"game":"baseball","category":"character"}))
                .unwrap();
        let start = root.join("HudFiles/hud.json");
        fs::create_dir(root.join("Config")).unwrap();
        fs::write(
            root.join("Config/GFX.ini"),
            format!("[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = {name}\n"),
        )
        .unwrap();
        for changed in [None, Some(key), Some("pack.json")] {
            fs::write(dir.join("pack.json"), &meta).unwrap();
            fs::write(dir.join(key), &files[key]).unwrap();
            fs::write(&start, hud).unwrap();
            fs::remove_file(&decoded).unwrap();
            let armed = Armed::new(root.clone(), Some(&reference)).unwrap();
            let verified = verify_installed(&root, &lineup, &reference, &expected).unwrap();
            fs::remove_file(&start).unwrap();
            if let Some(file) = changed {
                fs::write(dir.join(file), b"swap").unwrap();
            }
            fs::write(&decoded,json!({"GameID":"ace","Version":"2.3.0","Event Num":"0a","Away Roster 0":{"CharID":"DK"}}).to_string()).unwrap();
            let result = verified.capture(armed, &serial, 0, Duration::from_secs(1));
            if changed.is_some() {
                assert_eq!(result.unwrap_err(), MISMATCH);
            } else {
                assert_eq!(result.unwrap().unwrap()["hud"]["GameID"], "ace");
            }
        }
    }

    #[test]
    fn opening_rechecks_the_saved_code_and_active_pack() {
        use crate::tournament::{encode_rio_matchup, stock::fingerprint, stock::hook};
        let (_tmp, root, decoded, _) = fixture();
        let hud = "{}";
        let reference = format!("{:x}", Sha256::digest(hud));
        let files = std::collections::BTreeMap::from([("tex1_slot.png".to_owned(), vec![1])]);
        let code = root.join("GameSettings/GYQE01.ini");
        let gfx = root.join("Config/GFX.ini");
        for path in [&code, &gfx] {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
        }
        for rehearsal in [true, false] {
            let lineup = json!({"gameId":"league","rehearsal":rehearsal});
            let expected = fingerprint(&lineup, hud, &files).unwrap();
            let name = format!("League {}", &expected[..16]);
            let dir = root.join("TexturePacks").join(&name);
            fs::create_dir_all(&dir).unwrap();
            let meta =
                encode_rio_matchup(json!({"name":name,"game":"baseball","category":"character"}))
                    .unwrap();
            fs::write(dir.join("pack.json"), meta).unwrap();
            fs::write(dir.join("tex1_slot.png"), [1]).unwrap();
            let good = format!("[Gecko]\n+$Desk\n{}", hook::CODE);
            let active =
                format!("[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = {name}\n");
            for (path, text, accepted) in [
                (&code, good.as_str(), true),
                (&code, "[Gecko]\n+$Old\nC2017814 0000001F\n", !rehearsal),
                (&gfx, "[Settings]\nHiresTextures = True\n", false),
            ] {
                fs::write(&code, &good).unwrap();
                fs::write(&gfx, &active).unwrap();
                fs::write(root.join("HudFiles/hud.json"), hud).unwrap();
                let _ = fs::remove_file(&decoded);
                let armed = Armed::new(root.clone(), Some(&reference)).unwrap();
                let verified = verify_installed(&root, &lineup, &reference, &expected).unwrap();
                fs::write(path, text).unwrap();
                fs::write(&decoded,json!({"GameID":"ace","Version":"2.3.0","Event Num":"0a","Away Roster 0":{"CharID":"DK"}}).to_string()).unwrap();
                let result = verified.capture(armed, &AtomicU64::new(0), 0, Duration::from_secs(1));
                assert_eq!(result.is_ok(), accepted, "{text} {:?}", result.err());
            }
        }
    }

    /// FAMILY_FIXTURES contains codes/ID.txt and packs/ID/NAME for a0-byte7 (11 lines), 10-byte7 (32) and 10-lowbits (65).
    #[test]
    #[ignore = "needs the three published player codes and private packs"]
    fn only_the_matching_code_and_pack_reach_the_opening() {
        use crate::tournament::{encode_rio_matchup, stock::fingerprint};
        use std::collections::BTreeMap;
        fn pngs(dir: &Path, files: &mut BTreeMap<String, Vec<u8>>) {
            for entry in fs::read_dir(dir).unwrap().map(Result::unwrap) {
                let name = entry.file_name().into_string().unwrap();
                if entry.path().is_dir() {
                    pngs(&entry.path(), files);
                } else if name.starts_with("tex1_") {
                    assert!(files
                        .insert(name, fs::read(entry.path()).unwrap())
                        .is_none());
                }
            }
        }
        let source = PathBuf::from(std::env::var_os("FAMILY_FIXTURES").unwrap());
        let ids = ["a0-byte7", "10-byte7", "10-lowbits"];
        let codes =
            ids.map(|id| fs::read_to_string(source.join(format!("codes/{id}.txt"))).unwrap());
        let mut packs = Vec::new();
        for id in ids {
            for entry in fs::read_dir(source.join("packs").join(id)).unwrap() {
                let mut files = BTreeMap::new();
                pngs(&entry.unwrap().path(), &mut files);
                assert!(!files.is_empty());
                packs.push((id, files));
            }
        }
        let (_tmp, root, _, _) = fixture();
        fs::create_dir(root.join("GameSettings")).unwrap();
        fs::create_dir(root.join("Config")).unwrap();
        let hud = "{}";
        fs::write(root.join("HudFiles/hud.json"), hud).unwrap();
        let reference = format!("{:x}", Sha256::digest(hud));
        let lineup = json!({"gameId":"league","rehearsal":true});
        let (mut accepted, mut refused) = (0, 0);
        for (_, own) in packs.iter().filter(|(id, _)| *id == "10-lowbits") {
            let expected = fingerprint(&lineup, hud, own).unwrap();
            let name = format!("League {}", &expected[..16]);
            fs::write(
                root.join("Config/GFX.ini"),
                format!("[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = {name}\n"),
            )
            .unwrap();
            let dir = root.join("TexturePacks").join(&name);
            let meta =
                encode_rio_matchup(json!({"name":name,"game":"baseball","category":"character"}))
                    .unwrap();
            for (_, files) in &packs {
                fs::create_dir_all(&dir).unwrap();
                fs::write(dir.join("pack.json"), &meta).unwrap();
                for (key, data) in files {
                    fs::write(dir.join(key), data).unwrap();
                }
                // Every single code, every pair and no code.
                for mask in 0..8 {
                    let mut text = String::from("[Gecko]\n");
                    for (i, code) in codes.iter().enumerate() {
                        text += &format!("${i}\n{code}\n");
                    }
                    text += "[Gecko_Enabled]\n";
                    for i in (0..3).filter(|i| mask & (1 << i) != 0) {
                        text += &format!("${i}\n");
                    }
                    for file in ["GYQE01.ini", "GYQE01r0.ini"] {
                        let path = root.join("GameSettings").join(file);
                        fs::write(&path, &text).unwrap();
                        let result = verify_installed(&root, &lineup, &reference, &expected)
                            .and_then(|v| v.check_settings(&root));
                        fs::remove_file(path).unwrap();
                        let good = files == own && mask == 0b100;
                        assert_eq!(result.is_ok(), good, "{mask:03b} {:?}", result.err());
                        if good {
                            accepted += 1;
                        } else {
                            refused += 1;
                        }
                    }
                }
                fs::remove_dir_all(&dir).unwrap();
            }
        }
        println!(
            "{} packs, {accepted} accepted, {refused} refused",
            packs.len()
        );
        assert!(accepted > 0);
    }

    #[test]
    fn verified_watch_ignores_old_game_and_transient_writes() {
        let (_tmp, root, hud, _) = fixture();
        let digest = format!("{:x}", Sha256::digest(b"match"));
        let start = root.join("HudFiles/hud.json");
        assert!(Armed::new(root.clone(), Some(&digest)).is_err());
        fs::write(&start, b"changed").unwrap();
        assert!(Armed::new(root.clone(), Some(&digest)).is_err());
        fs::write(&start, b"match").unwrap();
        let watch = Armed::new(root, Some(&digest)).unwrap();
        let serial = AtomicU64::new(0);
        let mut next = read_game(&watch.root, false).unwrap()["hud"].take();
        next["GameID"] = json!("ace");
        next["Event Num"] = json!("0a");
        let writer = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(140));
            fs::write(&hud, b"{").unwrap();
            std::thread::sleep(Duration::from_millis(150));
            fs::write(&hud, next.to_string()).unwrap();
        });
        let data = watch
            .capture(&serial, 0, Duration::from_secs(5))
            .unwrap()
            .unwrap();
        writer.join().unwrap();
        assert_eq!(data["hud"]["GameID"], "ace");
        assert!(data["report"].is_null());
    }

    #[test]
    fn watch_skips_cancel_and_rejects_late_or_stale_events() {
        let (_tmp, root, hud, _) = fixture();
        let digest = format!("{:x}", Sha256::digest(b"input"));
        fs::write(root.join("HudFiles/hud.json"), b"input").unwrap();
        let old = fs::read(&hud).unwrap();
        fs::remove_file(&hud).unwrap();
        let make = || Armed::new(root.clone(), Some(&digest)).unwrap();
        let watch = make();
        let serial = AtomicU64::new(1);
        assert!(make()
            .capture(&serial, 0, Duration::from_secs(1))
            .unwrap()
            .is_none());
        fs::write(&hud, old).unwrap();
        assert!(watch
            .capture(&serial, 1, Duration::from_secs(1))
            .unwrap_err()
            .contains("Missed"));
        assert!(make()
            .capture(&serial, 1, Duration::from_millis(30))
            .unwrap_err()
            .contains("No new"));
    }

    #[test]
    fn picks_exact_game_and_live_does_not_require_stats() {
        let (_tmp, root, _, report) = fixture();
        fs::write(
            report.with_file_name("decoded.other_ae487fa36872f0.json"),
            "bad",
        )
        .unwrap();
        fs::write(
            report.with_file_name("quit.decode.other_e487fa36872f0.json"),
            "bad",
        )
        .unwrap();
        let data = read_game(&root, true).unwrap();
        assert_eq!(data["report"]["GameID"], data["hud"]["GameID"]);
        fs::rename(root.join("StatFiles"), root.join("other")).unwrap();
        assert!(read_game(&root, false).unwrap()["report"].is_null());
        assert!(read_game(&root, true).is_err());
    }

    #[test]
    fn rejects_duplicate_quit_stale_and_invalid_reports() {
        let (_tmp, root, _, report) = fixture();
        let second = report.with_file_name("decoded.other_e487fa36872f0.json");
        fs::copy(&report, &second).unwrap();
        assert!(read_game(&root, true)
            .unwrap_err()
            .contains("More than one"));
        fs::remove_file(second).unwrap();
        let original = fs::read_to_string(&report).unwrap();
        for invalid in [
            original.replace("None", "Away"),
            original.replace("184", "183"),
            original.replace("e487fa36872f0", "abcdef"),
            "{".into(),
        ] {
            fs::write(&report, invalid).unwrap();
            assert!(read_game(&root, true).is_err());
        }
    }

    #[test]
    fn supported_versions_are_read_and_others_are_named() {
        let (_tmp, root, hud, report) = fixture();
        let save = |path: &Path, version: &str| {
            let mut doc: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
            doc["Version"] = json!(version);
            fs::write(path, doc.to_string()).unwrap();
        };
        for version in ["2.3.0", "2.3.1", "2.3.2"] {
            save(&hud, version);
            save(&report, version);
            assert_eq!(read_game(&root, true).unwrap()["hud"]["Version"], version);
        }
        save(&report, "2.3.0");
        assert!(read_game(&root, true)
            .unwrap_err()
            .contains("different Rio versions"));
        save(&hud, "2.3.3");
        let error = read_game(&root, false).unwrap_err();
        assert!(error.contains("from Rio 2.3.3") && error.contains("supports Rio 2.3.2"));
        // A watch says so at once instead of waiting for 15 minutes.
        let watch = Armed {
            root,
            previous: None,
        };
        let error = watch
            .capture(&AtomicU64::new(0), 0, Duration::from_secs(5))
            .unwrap_err();
        assert!(error.contains("from Rio 2.3.3"));
    }

    #[test]
    fn labels_need_the_version_of_the_lineup() {
        let (mut hud, mut lineup) = pair();
        assert!(project_frame(&hud, &lineup, "abc").is_some());
        hud["Version"] = json!("2.3.2");
        assert!(project_frame(&hud, &lineup, "abc").is_none());
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        fs::create_dir_all(root.join("HudFiles")).unwrap();
        fs::write(root.join("HudFiles/decoded.hud.json"), hud.to_string()).unwrap();
        let error = label_frame(&root, &lineup, "abc").unwrap_err();
        assert!(error.contains("for Rio 2.3.0") && error.contains("from Rio 2.3.2"));
        lineup["version"] = json!("2.3.2");
        assert!(label_frame(&root, &lineup, "abc").is_ok());
    }

    #[test]
    fn limits_reads_and_keeps_errors_private() {
        let (_tmp, root, hud, report) = fixture();
        File::create(report).unwrap().set_len(LIMIT + 1).unwrap();
        assert!(read_game(&root, true).is_err());
        for bad in ["private-fragment", r#"{"GameID":"../private-fragment"}"#] {
            fs::write(&hud, bad).unwrap();
            let err = read_game(&root, false).unwrap_err();
            assert!(!err.contains("private-fragment") && !err.contains(root.to_str().unwrap()));
        }
        File::create(&hud).unwrap().set_len(LIMIT + 1).unwrap();
        assert!(read_game(&root, false).is_err());
        assert!(read_game(&root.join("HudFiles/.."), false).is_err());
        assert!(read_game(Path::new("."), false).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_links_and_non_files() {
        use std::os::unix::fs::symlink;
        let (_tmp, root, hud, report) = fixture();
        let alias = root.join("alias");
        symlink(&root, &alias).unwrap();
        assert!(read_game(&alias, false).is_err());
        fs::rename(&report, root.join("real")).unwrap();
        symlink(root.join("real"), &report).unwrap();
        assert!(read_game(&root, true).is_err());
        fs::rename(root.join("HudFiles"), root.join("realhud")).unwrap();
        symlink(root.join("realhud"), root.join("HudFiles")).unwrap();
        assert!(read_game(&root, false).is_err());
        assert!(!safe_path(hud.parent().unwrap(), false));
    }
}
