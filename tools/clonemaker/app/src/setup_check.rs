//! What the checklist for a new league player can see on this computer. Everything here only reads the
//! Rio user folder and the disc. Only the chosen places are stored, in the app's own settings.
//! The facts about Rio's files were read in Rio's code, version 2.3.2.
use crate::{
    links, rio_disc,
    season_reports::{read_file, safe_path},
    selftest,
    tournament::stock,
    tournament_library::store_entry,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, ErrorKind, Read},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

const SETTINGS: &str = "Player setup";
const NOT_RIO: &str = "This is not Rio's user folder. In Rio, select File, then Open User Folder. Choose the folder that opens. Start Rio once first if you have just installed it.";
const LINKED: &str = "Front Office cannot use this folder, because it is a link or on another computer. Choose the real folder on this computer.";
const UNREAD: &str = "Front Office could not read this.";
/// Rio's own limit for one roster file.
const ROSTER_LIMIT: u64 = 1024 * 1024;
const MAX_ROSTERS: usize = 500;
const MAX_REPORTS: usize = 50_000;

// ---------------------------------------------------------------- what the app remembers

#[derive(Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Saved {
    rio_folder: Option<PathBuf>,
    disc: Option<Disc>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Disc {
    path: PathBuf,
    /// Set after a check. The size and time tell whether the file is still the same one.
    checked: Option<Checked>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Checked {
    size: u64,
    modified: u64,
    result: DiscResult,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum DiscResult {
    /// The original game by Rio's own rule. It can be a trimmed copy.
    Original,
    /// The USA game, but Rio refuses it with a Game Mode: changed, or incomplete.
    Changed,
    /// Another region.
    Region,
    /// A disc image of something else.
    Other,
    /// Not a plain disc image: compressed, or no disc at all.
    Packed,
    Unread,
}

/// One change at a time, because each of them rewrites the whole file.
static STORE: Mutex<()> = Mutex::new(());

fn settings_folder(app: &AppHandle) -> Result<PathBuf, String> {
    match app.state::<selftest::Options>().scratch_dir()? {
        Some(dir) => Ok(dir.to_owned()),
        None => app.path().app_data_dir().map_err(|e| e.to_string()),
    }
}

fn load(folder: &Path) -> Saved {
    fs::read(folder.join(format!("{SETTINGS}.json")))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn change(folder: &Path, edit: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let _lock = STORE.lock().unwrap_or_else(|e| e.into_inner());
    let mut saved = load(folder);
    edit(&mut saved);
    let failed = "Front Office could not remember your choice. Check that this computer has free space, then try again.";
    let json = serde_json::to_vec(&saved).map_err(|_| failed)?;
    store_entry(folder, SETTINGS, &json).map_err(|_| failed.into())
}

// ---------------------------------------------------------------- the Rio user folder

/// Rio makes these two folders at every start. Its settings can be somewhere else on Linux.
fn is_rio_folder(path: &Path) -> bool {
    ["HudFiles", "StatFiles"]
        .iter()
        .all(|name| safe_path(&path.join(name), true))
}

/// The chosen folder, or the "User" folder beside the program if somebody chose the program's folder.
fn accept(chosen: &Path) -> Result<PathBuf, String> {
    if let Some(found) = [chosen.to_owned(), chosen.join("User"), chosen.join("user")]
        .into_iter()
        .find(|p| is_rio_folder(p))
    {
        return Ok(found);
    }
    if !safe_path(chosen, true) && chosen.is_dir() {
        return Err(LINKED.into());
    }
    Err(NOT_RIO.into())
}

/// Rio for Windows writes down where its user folder is, and reads it at the next start.
#[cfg(windows)]
fn noted_by_rio() -> Option<PathBuf> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::{
        w,
        Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ},
    };
    let mut text = [0u16; 2048];
    let mut size = size_of_val(&text) as u32;
    // SAFETY: the two names are constants, and the buffer is as long as the size says.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Project Rio"),
            w!("UserConfigPath"),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            text.as_mut_ptr().cast(),
            &mut size,
        )
    };
    let end = text.iter().position(|c| *c == 0)?;
    (status == 0 && end > 0).then(|| std::ffi::OsString::from_wide(&text[..end]).into())
}
#[cfg(not(windows))]
fn noted_by_rio() -> Option<PathBuf> {
    None
}

/// Where Rio keeps its files if it is not a portable copy, in the order in which Rio looks.
fn usual_places(
    os: &str,
    noted: Option<PathBuf>,
    home: Option<PathBuf>,
    data: Option<PathBuf>,
    documents: Option<PathBuf>,
) -> Vec<PathBuf> {
    let (first, name) = match os {
        "windows" => (documents.map(|d| d.join("Project Rio")), "Project Rio"),
        "macos" => (None, "Project Rio"),
        _ => (home.map(|h| h.join(".project-rio")), "project-rio"),
    };
    let mut places: Vec<PathBuf> = Vec::new();
    for place in [noted, first, data.map(|d| d.join(name))] {
        // Rio's note mixes both slashes and ends with one.
        let Some(place) = place.map(|p| p.components().collect::<PathBuf>()) else {
            continue;
        };
        let same = |p: &PathBuf| p.as_os_str().eq_ignore_ascii_case(place.as_os_str());
        if place.is_absolute() && !places.iter().any(same) {
            places.push(place);
        }
    }
    places
}

fn places(app: &AppHandle) -> Vec<PathBuf> {
    let path = app.path();
    usual_places(
        std::env::consts::OS,
        noted_by_rio(),
        path.home_dir().ok(),
        path.data_dir().ok(),
        path.document_dir().ok(),
    )
    .into_iter()
    .filter(|p| is_rio_folder(p))
    .collect()
}

/// For the other parts of the app that need the folder. None: nothing chosen yet, or it is gone.
pub(crate) fn remembered_rio_folder(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    Ok(load(&settings_folder(app)?)
        .rio_folder
        .filter(|p| is_rio_folder(p)))
}

fn remember_folder(folder: &Path, root: PathBuf) -> Result<String, String> {
    let text = root
        .to_str()
        .ok_or("Front Office cannot use a folder with this name. Choose another one.")?
        .to_owned();
    change(folder, |saved| saved.rio_folder = Some(root))?;
    Ok(text)
}

async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| "Front Office could not finish the check. Try again.".to_string())?
}

#[tauri::command]
pub(crate) async fn rio_folder(app: AppHandle) -> Result<Option<String>, String> {
    background(move || Ok(remembered_rio_folder(&app)?.and_then(|p| p.to_str().map(str::to_owned))))
        .await
}

#[tauri::command]
pub(crate) async fn choose_rio_folder(app: AppHandle) -> Result<Option<String>, String> {
    background(move || {
        let Some(chosen) = app
            .dialog()
            .file()
            .set_title("Choose Rio's user folder")
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let root = accept(&chosen.into_path().map_err(|_| NOT_RIO)?)?;
        remember_folder(&settings_folder(&app)?, root).map(Some)
    })
    .await
}

/// The page names one of the places that check_setup listed. Any other path is refused.
#[tauri::command]
pub(crate) async fn use_usual_rio_folder(app: AppHandle, path: PathBuf) -> Result<String, String> {
    background(move || {
        if !places(&app).contains(&path) {
            return Err(NOT_RIO.into());
        }
        remember_folder(&settings_folder(&app)?, path)
    })
    .await
}

// ---------------------------------------------------------------- the disc

fn stamp(meta: &fs::Metadata) -> (u64, u64) {
    let time = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
    let nanos = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    (meta.len(), nanos.as_nanos() as u64)
}

/// The first bytes say what it is. Only the USA game is read to the end.
fn inspect_disc(
    path: &Path,
    is_original: impl FnOnce(&mut File) -> io::Result<bool>,
) -> DiscResult {
    let inner = || -> io::Result<DiscResult> {
        let mut file = File::open(path)?;
        let mut head = [0; 32];
        match file.read_exact(&mut head) {
            Err(e) if e.kind() == ErrorKind::UnexpectedEof => return Ok(DiscResult::Packed),
            other => other?,
        }
        // The mark of a plain GameCube disc image
        if head[28..] != [0xC2, 0x33, 0x9F, 0x3D] {
            return Ok(DiscResult::Packed);
        }
        if &head[..3] != b"GYQ" {
            return Ok(DiscResult::Other);
        }
        if &head[..6] != b"GYQE01" {
            return Ok(DiscResult::Region);
        }
        Ok(if is_original(&mut file)? {
            DiscResult::Original
        } else {
            DiscResult::Changed
        })
    };
    inner().unwrap_or(DiscResult::Unread)
}

fn check_disc(
    path: &Path,
    is_original: impl FnOnce(&mut File) -> io::Result<bool>,
) -> Option<Checked> {
    let before = fs::symlink_metadata(path).ok()?;
    let result = if before.is_file() {
        inspect_disc(path, is_original)
    } else {
        DiscResult::Unread
    };
    let (size, modified) = stamp(&fs::symlink_metadata(path).ok()?);
    Some(Checked {
        size,
        modified,
        result: if stamp(&before) == (size, modified) {
            result
        } else {
            DiscResult::Unread
        },
    })
}

#[derive(Serialize)]
struct DiscView {
    /// "none", "gone", "unchecked", or one of DiscResult
    state: Value,
    name: Option<String>,
}

fn disc_view(disc: Option<&Disc>) -> DiscView {
    let Some(disc) = disc else {
        return DiscView {
            state: "none".into(),
            name: None,
        };
    };
    let state = match fs::symlink_metadata(&disc.path) {
        Err(_) => "gone".into(),
        Ok(now) => match &disc.checked {
            Some(c) if (c.size, c.modified) == stamp(&now) => {
                serde_json::to_value(c.result).unwrap_or_default()
            }
            _ => "unchecked".into(),
        },
    };
    DiscView {
        state,
        name: disc
            .path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned()),
    }
}

/// Only remembers the file. Reading it takes some seconds and is check_setup_disc's job.
#[tauri::command]
pub(crate) async fn choose_setup_disc(app: AppHandle) -> Result<bool, String> {
    background(move || {
        let Some(file) = app
            .dialog()
            .file()
            .set_title("Choose your Mario Superstar Baseball disc")
            .add_filter("Game disc", &["iso", "gcm"])
            .add_filter("All files", &["*"])
            .blocking_pick_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|_| UNREAD)?;
        change(&settings_folder(&app)?, |saved| {
            saved.disc = Some(Disc {
                path,
                checked: None,
            })
        })?;
        Ok(true)
    })
    .await
}

/// Reads the remembered disc if nobody has, or if the file has changed.
#[tauri::command]
pub(crate) async fn check_setup_disc(app: AppHandle) -> Result<(), String> {
    background(move || {
        let folder = settings_folder(&app)?;
        let Some(disc) = load(&folder).disc else {
            return Ok(());
        };
        if disc_view(Some(&disc)).state != "unchecked" {
            return Ok(());
        }
        let checked = check_disc(&disc.path, rio_disc::is_original);
        change(&folder, |saved| {
            // The player may have chosen another one in the meantime.
            if let Some(now) = saved.disc.as_mut().filter(|d| d.path == disc.path) {
                now.checked = checked;
            }
        })
    })
    .await
}

// ---------------------------------------------------------------- the rosters

#[derive(Default, PartialEq)]
struct Player {
    character: Option<u64>,
    position: Option<u64>,
    bats: Option<u64>,
    throws: Option<u64>,
    superstar: bool,
    captain: bool,
}

/// What Rio uses of a roster file. Two files with the same values are the same club for Rio.
struct Roster {
    id: String,
    name: String,
    logo: Option<u64>,
    players: Vec<Player>,
    /// Set if the club has no captain on purpose.
    no_captain: Option<Option<u64>>,
}

fn whole(fields: &Value, key: &str, max: u64) -> Result<Option<u64>, ()> {
    match fields.get(key) {
        None => Ok(None),
        // Rio compares numbers, so 1.0 is also 1.
        Some(v) => v
            .as_f64()
            .filter(|n| n.fract() == 0.0 && (0.0..=max as f64).contains(n))
            .map(|n| Some(n as u64))
            .ok_or(()),
    }
}

/// Follows Rio's reader. None if Rio would not take the file either.
fn roster(doc: &Value) -> Option<Roster> {
    let read = || -> Result<Roster, ()> {
        if doc["Roster Format"].as_f64() != Some(1.0) {
            return Err(());
        }
        let text = |key: &str| match doc.get(key) {
            None => Ok(""),
            Some(v) => v.as_str().ok_or(()),
        };
        let flag = |fields: &Value, key: &str| Ok(whole(fields, key, 1)? == Some(1));
        let list = doc["Players"]
            .as_array()
            .filter(|l| l.len() <= 9)
            .ok_or(())?;
        let mut players = Vec::new();
        for p in list {
            if !p.is_object() {
                return Err(());
            }
            players.push(Player {
                character: whole(p, "CharID", 53)?,
                position: whole(p, "Fielding Position", 8)?,
                bats: whole(p, "Batting Hand", 1)?,
                throws: whole(p, "Fielding Hand", 1)?,
                superstar: flag(p, "Superstar")?,
                captain: flag(p, "Captain")?,
            });
        }
        players.resize_with(9, Player::default);
        let chemistry = whole(doc, "Logo and Chemistry CharID", 53)?;
        let no_captain = flag(doc, "No Captain")?.then_some(chemistry);
        let captains = players.iter().filter(|p| p.captain).count();
        if captains > 1 || captains > 0 && no_captain.is_some() {
            return Err(());
        }
        Ok(Roster {
            id: text("ID")?.to_lowercase(),
            name: text("Name")?.trim().to_owned(),
            logo: whole(doc, "Logo", 47)?,
            players,
            no_captain,
        })
    };
    read().ok()
}

impl Roster {
    fn complete(&self) -> bool {
        let captain = self.no_captain.is_some() || self.players.iter().any(|p| p.captain);
        let positions: std::collections::BTreeSet<_> =
            self.players.iter().filter_map(|p| p.position).collect();
        captain
            && !self.name.is_empty()
            && positions.len() == 9
            && self
                .players
                .iter()
                .all(|p| p.character.is_some() && p.bats.is_some() && p.throws.is_some())
    }

    /// Somebody would take this one for the club, by its ID or by its name in Rio's list.
    fn looks_like(&self, club: &Roster) -> bool {
        !club.id.is_empty() && self.id == club.id
            || self.name.to_lowercase() == club.name.to_lowercase()
    }

    /// A league without a logo for the club leaves it to the player.
    fn plays_like(&self, club: &Roster) -> bool {
        self.name == club.name
            && self.players == club.players
            && self.no_captain == club.no_captain
            && (club.logo.is_none() || self.logo == club.logo)
    }
}

/// The rosters that Rio lists, and whether there are files that only Rio can read.
fn rio_rosters(root: &Path) -> Result<(Vec<Roster>, bool), String> {
    let dir = root.join("Rosters");
    if fs::symlink_metadata(&dir).is_err_and(|e| e.kind() == ErrorKind::NotFound) {
        return Ok((Vec::new(), false));
    }
    if !safe_path(&dir, true) {
        return Err(UNREAD.into());
    }
    let (mut rosters, mut skipped, mut seen) = (Vec::new(), false, 0);
    for entry in fs::read_dir(&dir).map_err(|_| UNREAD)? {
        let entry = entry.map_err(|_| UNREAD)?;
        if !entry
            .file_name()
            .to_string_lossy()
            .to_lowercase()
            .ends_with(".json")
        {
            continue;
        }
        seen += 1;
        if seen > MAX_ROSTERS {
            return Ok((rosters, true));
        }
        let Ok(meta) = fs::symlink_metadata(entry.path()) else {
            skipped = true;
            continue;
        };
        // Rio also leaves out folders and files that are empty or too big.
        if meta.is_dir() || meta.is_file() && (meta.len() == 0 || meta.len() > ROSTER_LIMIT) {
            continue;
        }
        match read_file(&entry.path(), UNREAD) {
            Ok(bytes) => rosters.extend(
                serde_json::from_slice(&bytes)
                    .ok()
                    .and_then(|doc| roster(&doc)),
            ),
            Err(_) => skipped = true,
        }
    }
    Ok((rosters, skipped))
}

fn compare(wanted: &Value, found: &Result<(Vec<Roster>, bool), String>) -> &'static str {
    let Some(club) = roster(wanted).filter(Roster::complete) else {
        return "incomplete";
    };
    let Ok((files, skipped)) = found else {
        return "unread";
    };
    let (same, other): (Vec<_>, Vec<_>) = files
        .iter()
        .filter(|f| f.looks_like(&club))
        .partition(|f| f.plays_like(&club));
    match (same.is_empty(), other.is_empty()) {
        (false, true) => "same",
        (false, false) => "both",
        (true, false) => "different",
        (true, true) if *skipped => "unread",
        (true, true) => "missing",
    }
}

// ---------------------------------------------------------------- the last game's version

#[derive(Debug, PartialEq, Serialize)]
struct LastGame {
    /// "none": no game was played here. "unread": there is a game, but its version is not readable.
    state: &'static str,
    version: Option<String>,
}

/// Rio has no file with its own version. Only the files of a game name the version that played it.
fn last_game(root: &Path) -> LastGame {
    let newest = || -> Result<Option<PathBuf>, String> {
        let mut newest: Option<(SystemTime, PathBuf)> = None;
        let mut add = |path: PathBuf| -> Result<(), String> {
            let time = match fs::symlink_metadata(&path) {
                Ok(meta) => meta.modified().map_err(|_| UNREAD)?,
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
                Err(_) => return Err(UNREAD.into()),
            };
            if newest.as_ref().is_none_or(|(t, _)| time > *t) {
                newest = Some((time, path));
            }
            Ok(())
        };
        add(root.join("HudFiles").join("decoded.hud.json"))?;
        let dir = root.join("StatFiles").join("MarioSuperstarBaseball");
        if fs::symlink_metadata(&dir).is_ok() {
            if !safe_path(&dir, true) {
                return Err(UNREAD.into());
            }
            for (i, entry) in fs::read_dir(&dir).map_err(|_| UNREAD)?.enumerate() {
                let entry = entry.map_err(|_| UNREAD)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if i >= MAX_REPORTS {
                    return Err(UNREAD.into());
                }
                if name.starts_with("decoded.") && name.ends_with(".json") {
                    add(entry.path())?;
                }
            }
        }
        Ok(newest.map(|(_, path)| path))
    };
    let unread = LastGame {
        state: "unread",
        version: None,
    };
    let path = match newest() {
        Ok(Some(path)) => path,
        Ok(None) => {
            return LastGame {
                state: "none",
                version: None,
            }
        }
        Err(_) => return unread,
    };
    let version = read_file(&path, UNREAD)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .and_then(|doc| doc["Version"].as_str().map(str::to_owned))
        .filter(|v| {
            (1..=24).contains(&v.len())
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.+-".contains(&b))
        });
    match version {
        Some(_) => LastGame {
            state: "found",
            version,
        },
        None => unread,
    }
}

// ---------------------------------------------------------------- all together

/// Some Linux systems keep Rio's settings apart from the user folder.
fn rio_settings(root: &Path, apart: Option<(PathBuf, PathBuf)>) -> PathBuf {
    match apart {
        Some((data, config)) if root == data.join("project-rio") => config.join("project-rio"),
        _ => root.join("Config"),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InFolder {
    last_game: LastGame,
    /// Rio has made this folder at every start since 2.3.2.
    rosters_folder: bool,
    rosters: Vec<&'static str>,
    /// None if the settings are not readable.
    old_code: Option<bool>,
    old_pack: Option<bool>,
    /// Something was not readable, and OneDrive has files that are not on this computer.
    only_in_cloud: bool,
}

fn any_in_cloud(root: &Path, settings: &Path) -> bool {
    let inside = |dir: PathBuf| {
        let entries = fs::read_dir(&dir).into_iter().flatten().flatten();
        std::iter::once(dir).chain(entries.take(MAX_ROSTERS).map(|e| e.path()))
    };
    ["Rosters", "HudFiles", "GameSettings"]
        .iter()
        .flat_map(|name| inside(root.join(name)))
        .chain(inside(
            root.join("StatFiles").join("MarioSuperstarBaseball"),
        ))
        .chain([settings.to_owned(), settings.join("GFX.ini")])
        .any(|p| links::only_in_cloud(&p))
}

fn look(root: &Path, settings: &Path, rosters: &[Value]) -> InFolder {
    let found = rio_rosters(root);
    let (old_code, old_pack) = stock::hook::leftovers(root, settings).ok().unzip();
    let last_game = last_game(root);
    let rosters: Vec<_> = rosters.iter().map(|r| compare(r, &found)).collect();
    let unread = last_game.state == "unread" || rosters.contains(&"unread") || old_code.is_none();
    InFolder {
        only_in_cloud: unread && any_in_cloud(root, settings),
        last_game,
        rosters_folder: fs::symlink_metadata(root.join("Rosters")).is_ok(),
        rosters,
        old_code,
        old_pack,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Setup {
    /// "none", "gone" or "found"
    folder: &'static str,
    path: Option<String>,
    /// Rio folders in the usual places, offered while none is chosen
    places: Vec<String>,
    inside: Option<InFolder>,
    disc: DiscView,
}

fn text(path: PathBuf) -> Option<String> {
    path.to_str().map(str::to_owned)
}

/// `rosters` are the league's roster files. The answer has one result for each, in the same order.
#[tauri::command]
pub(crate) async fn check_setup(app: AppHandle, rosters: Vec<Value>) -> Result<Setup, String> {
    background(move || {
        if rosters.len() > 4 {
            return Err("Too many rosters for one check.".into());
        }
        let saved = load(&settings_folder(&app)?);
        let disc = disc_view(saved.disc.as_ref());
        let remembered = saved.rio_folder.is_some();
        let Some(root) = saved.rio_folder.filter(|p| is_rio_folder(p)) else {
            return Ok(Setup {
                folder: if remembered { "gone" } else { "none" },
                path: None,
                places: places(&app).into_iter().filter_map(text).collect(),
                inside: None,
                disc,
            });
        };
        let apart = cfg!(target_os = "linux")
            .then(|| Some((app.path().data_dir().ok()?, app.path().config_dir().ok()?)))
            .flatten();
        let inside = look(&root, &rio_settings(&root, apart), &rosters);
        Ok(Setup {
            folder: "found",
            path: text(root),
            places: Vec::new(),
            inside: Some(inside),
            disc,
        })
    })
    .await
}

#[cfg(test)]
mod tests;
