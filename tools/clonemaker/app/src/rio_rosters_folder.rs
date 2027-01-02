//! Puts the roster files of one game into the folder `Rosters` of Rio's user folder.
//!
//! Read in the code of Rio 2.3.2 (`MSB_Roster.cpp`): Rio loads every `*.json` directly in that folder and goes by
//! the `ID` inside. If two files have the same one, the file that is named after its roster keeps it, and Rio
//! writes a new ID into the other. Rio renames a file when somebody saves the roster under another name. So a club
//! is looked up by its ID first, and no second file with the same ID is ever made.
use crate::setup_check::remembered_rio_folder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use tauri::AppHandle;

/// Rio keeps keys that it does not know. This one says whether the roster is still as Front Office wrote it.
const MARK: &str = "Front Office SHA256";
/// Rio does not look into folders inside `Rosters`.
const COPIES: &str = "Replaced by Front Office";
/// Rio's own limit for a roster file.
const MAX_SIZE: u64 = 1024 * 1024;
const CAPTAINS: [u8; 12] = [0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 17, 19];

const CHECK: &str =
    "A lineup of this game is not complete or has a wrong value. Nothing was written. Ask the organizer.";
const FOLDER: &str = "The Rosters folder of Rio is a shortcut to another place, or not a folder. Nothing was written. Put a normal folder named Rosters into Rio's user folder, then try again.";
const DENIED: &str = "Front Office could not write into Rio's Rosters folder. Check that the folder is not read-only and that the disk is not full, then try again.";
const CHANGED: &str = "A roster in Rio's folder changed just now. Select Put rosters in Rio again.";

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields)]
struct Player {
    #[serde(rename = "CharID")]
    character: u8,
    #[serde(rename = "Fielding Position")]
    position: u8,
    #[serde(rename = "Batting Hand")]
    bats: u8,
    #[serde(rename = "Fielding Hand")]
    throws: u8,
    #[serde(rename = "Superstar")]
    superstar: u8,
    #[serde(rename = "Captain")]
    captain: u8,
    #[serde(rename = "Player ID")]
    id: String,
    #[serde(rename = "Player Name")]
    name: String,
    #[serde(rename = "Jersey Number", skip_serializing_if = "Option::is_none")]
    number: Option<String>,
}

/// Only what a roster from Front Office has. A website cannot add anything to the file.
#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields)]
pub(crate) struct Roster {
    #[serde(rename = "Roster Format")]
    format: u8,
    #[serde(rename = "ID")]
    id: String,
    #[serde(rename = "Name")]
    name: String,
    #[serde(rename = "Logo", skip_serializing_if = "Option::is_none")]
    logo: Option<u8>,
    #[serde(rename = "Players")]
    players: Vec<Player>,
}

#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum State {
    New,
    Updated,
    Unchanged,
}

#[derive(Serialize, Debug)]
pub(crate) struct Written {
    name: String,
    file: String,
    state: State,
    /// Where the replaced file is now, inside the Rosters folder.
    copy: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Kind {
    /// The same club, but the file is not as Front Office wrote it.
    Changed,
    /// Another roster with the same name.
    Other,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Question {
    id: String,
    name: String,
    file: String,
    kind: Kind,
    /// What the file says now, for the comparison on screen.
    in_rio: Value,
    /// Stands for exactly this file and exactly this new roster.
    answer: String,
}

/// With questions, nothing was written.
#[derive(Serialize, Debug, Default)]
pub(crate) struct Outcome {
    folder: String,
    written: Vec<Written>,
    questions: Vec<Question>,
}

fn text(s: &str) -> bool {
    !s.is_empty()
        && s.trim() == s
        && s.encode_utf16().count() <= 64
        && !s.chars().any(char::is_control)
}

fn check(r: &Roster) -> Result<(), String> {
    let hex = |s: &str| {
        s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    let mut ids = BTreeSet::new();
    let good = r.format == 1
        && r.id.len() == 32
        && hex(&r.id)
        && text(&r.name)
        && r.logo.is_none_or(|logo| logo < 48)
        && r.players.len() == 9
        && r.players
            .iter()
            .map(|p| p.position)
            .collect::<BTreeSet<_>>()
            == (0..9).collect()
        && r.players.iter().all(|p| {
            p.character < 54
                && [p.bats, p.throws, p.superstar, p.captain]
                    .iter()
                    .all(|v| *v < 2)
                && uuid::Uuid::try_parse(&p.id).is_ok()
                && ids.insert(&p.id)
                && text(&p.name)
                && p.number.as_ref().is_none_or(|n| {
                    (1..=3).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit())
                })
        })
        && r.players
            .iter()
            .filter(|p| p.captain == 1)
            .map(|p| CAPTAINS.contains(&p.character))
            .collect::<Vec<_>>()
            == [true];
    good.then_some(()).ok_or_else(|| CHECK.into())
}

/// The name that Rio itself would give the file (`FileStemForName`), if that is a plain name on every system.
/// For any other club name, a name from the checked ID.
fn stem(r: &Roster) -> String {
    let name = r.name.as_str();
    let first = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let device = ["con", "prn", "aux", "nul", "conin$", "conout$"].contains(&first.as_str())
        || (first.starts_with("com") || first.starts_with("lpt")) && first.chars().count() == 4;
    let plain = name.len() <= 120
        && !name.starts_with('.')
        && !name.ends_with('.')
        && !device
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || " -_'&().,!+#’".contains(c));
    if plain {
        name.into()
    } else {
        format!("Club {}", &r.id[..8])
    }
}

/// Rio writes whole numbers, other programs may write 1.0. Both mean the same.
fn canonical(value: &Value) -> Value {
    match value {
        Value::Number(n) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 && f.abs() < 1e15 => json!(f as i64),
            _ => value.clone(),
        },
        Value::Array(list) => list.iter().map(canonical).collect(),
        Value::Object(map) => map
            .iter()
            .map(|(key, value)| (key.clone(), canonical(value)))
            .collect(),
        _ => value.clone(),
    }
}

/// The content without our own mark, always in the same order.
fn content(doc: &Value) -> Vec<u8> {
    let mut doc = canonical(doc);
    if let Some(map) = doc.as_object_mut() {
        map.remove(MARK);
    }
    doc.sort_all_objects();
    doc.to_string().into_bytes()
}

fn digest(parts: &[&[u8]]) -> String {
    let mut hash = Sha256::new();
    for part in parts {
        hash.update((part.len() as u64).to_be_bytes());
        hash.update(part);
    }
    format!("{:x}", hash.finalize())
}

struct Found {
    path: PathBuf,
    bytes: Vec<u8>,
    doc: Value,
}

impl Found {
    fn text(&self, key: &str) -> &str {
        self.doc[key].as_str().unwrap_or_default().trim()
    }
    fn untouched(&self) -> bool {
        self.doc[MARK] == json!(digest(&[&content(&self.doc)]))
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// The folder itself, never what a link points to.
fn real_folder(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(m) if m.is_dir() && !m.file_type().is_symlink() => Ok(()),
        Ok(_) => Err(FOLDER.into()),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            fs::create_dir(path).map_err(|_| DENIED.into())
        }
        Err(_) => Err(DENIED.into()),
    }
}

/// Every roster that Rio would load. Links are left alone, and so are files that Rio could not read either.
fn scan(dir: &Path) -> Result<Vec<Found>, String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(dir).map_err(|_| DENIED)? {
        let entry = entry.map_err(|_| DENIED)?;
        let path = entry.path();
        let json = path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("json"));
        // Neither of these follows a link.
        let (Ok(kind), Ok(meta)) = (entry.file_type(), entry.metadata()) else {
            continue;
        };
        if !json || !kind.is_file() || meta.len() > MAX_SIZE {
            continue;
        }
        let Ok(bytes) = fs::read(&path) else {
            continue;
        };
        if let Ok(doc @ Value::Object(_)) = serde_json::from_slice(&bytes) {
            found.push(Found { path, bytes, doc });
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

/// Only the values that the window compares. The rest of a file of the player stays where it is.
fn shown(doc: &Value) -> Value {
    let pick = |value: &Value, keys: &[&str]| -> Map<String, Value> {
        keys.iter()
            .filter_map(|key| Some((key.to_string(), value.get(key)?.clone())))
            .filter(|(_, v)| v.is_number() || v.as_str().is_some_and(|s| s.len() <= 400))
            .collect()
    };
    let mut result = pick(doc, &["Name", "Logo"]);
    let players = doc["Players"].as_array().map_or(&[][..], Vec::as_slice);
    let keys = [
        "CharID",
        "Fielding Position",
        "Batting Hand",
        "Fielding Hand",
        "Superstar",
        "Captain",
        "Player ID",
        "Player Name",
        "Jersey Number",
    ];
    result.insert(
        "Players".into(),
        players
            .iter()
            .take(9)
            .map(|p| Value::Object(pick(p, &keys)))
            .collect(),
    );
    Value::Object(result)
}

/// Writes next to the file and renames, as Rio does, so nobody ever sees half a roster.
/// The name does not end in .json until then, so Rio does not load it.
fn save(path: &Path, bytes: &[u8], replace: bool) -> Result<(), String> {
    let dir = path.parent().ok_or(DENIED)?;
    let mut file = tempfile::Builder::new()
        .prefix(".front-office-")
        .suffix(".tmp")
        .tempfile_in(dir)
        .map_err(|_| DENIED)?;
    file.write_all(bytes)
        .and_then(|()| file.as_file().sync_all())
        .map_err(|_| DENIED)?;
    let result = if replace {
        file.persist(path)
    } else {
        file.persist_noclobber(path)
    };
    match result {
        Ok(_) => Ok(()),
        Err(e) if e.error.kind() == ErrorKind::AlreadyExists => Err(CHANGED.into()),
        Err(_) => Err(DENIED.into()),
    }
}

/// A name that is not taken, counted as Rio counts.
fn free(dir: &Path, stem: &str) -> Result<PathBuf, String> {
    for i in 1..1000 {
        let path = dir.join(match i {
            1 => format!("{stem}.json"),
            _ => format!("{stem} ({i}).json"),
        });
        match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(path),
            Err(_) => return Err(DENIED.into()),
            Ok(m) if m.file_type().is_symlink() => {
                return Err(format!(
                    "“{}” in Rio's Rosters folder is a shortcut to another place. Nothing was written. Move it out of the folder, then try again.",
                    file_name(&path)
                ))
            }
            Ok(_) => {}
        }
    }
    Err(DENIED.into())
}

fn keep_copy(dir: &Path, old: &Found, time: &str) -> Result<String, String> {
    let copies = dir.join(COPIES);
    real_folder(&copies)?;
    let name = file_name(&old.path);
    let short: String = name[..name.len() - ".json".len()]
        .chars()
        .take(50)
        .collect();
    let path = free(&copies, &format!("{short} {time}"))?;
    save(&path, &old.bytes, false)?;
    Ok(format!("{COPIES}/{}", file_name(&path)))
}

enum Plan<'a> {
    Keep(&'a Found),
    Replace(&'a Found),
    Create(PathBuf),
}

fn put(root: &Path, rosters: &[Roster], agreed: &[String], time: &str) -> Result<Outcome, String> {
    let mut names = BTreeSet::new();
    let mut ids = BTreeSet::new();
    if rosters.is_empty() || rosters.len() > 2 {
        return Err(CHECK.into());
    }
    for r in rosters {
        check(r)?;
        if !names.insert(r.name.to_lowercase()) || !ids.insert(&r.id) {
            return Err(CHECK.into());
        }
    }
    if !root.is_absolute() || !root.is_dir() {
        return Err("Front Office cannot find Rio's user folder any more. Choose it again.".into());
    }
    let dir = root.join("Rosters");
    real_folder(&dir)?;
    let found = scan(&dir)?;

    let mut outcome = Outcome {
        folder: dir.display().to_string(),
        ..Outcome::default()
    };
    let mut plans = Vec::new();
    for r in rosters {
        let mut doc = serde_json::to_value(r).map_err(|_| CHECK)?;
        doc[MARK] = json!(digest(&[&content(&doc)]));
        doc.sort_all_objects();
        let mut bytes = serde_json::to_vec_pretty(&doc).map_err(|_| CHECK)?;
        bytes.push(b'\n');

        let stem = stem(r);
        let mine: Vec<_> = found.iter().filter(|f| f.text("ID") == r.id).collect();
        // Of two files with this ID, Rio lets the one keep it that is named after its roster.
        let mine = mine
            .iter()
            .find(|f| file_name(&f.path) == format!("{}.json", f.text("Name")))
            .or(mine.first());
        let same_name = found.iter().find(|f| {
            f.text("Name").to_lowercase() == r.name.to_lowercase()
                && !rosters.iter().any(|r| r.id == f.text("ID"))
        });
        let (old, kind) = match (mine, same_name) {
            (Some(f), _) if content(&f.doc) == content(&doc) => {
                plans.push((r, Plan::Keep(f), bytes));
                continue;
            }
            (Some(f), _) => (*f, Kind::Changed),
            (None, Some(f)) => (f, Kind::Other),
            (None, None) => {
                plans.push((r, Plan::Create(free(&dir, &stem)?), bytes));
                continue;
            }
        };
        let answer = digest(&[&old.bytes, &bytes]);
        if !(kind == Kind::Changed && old.untouched() || agreed.contains(&answer)) {
            outcome.questions.push(Question {
                id: r.id.clone(),
                name: r.name.clone(),
                file: file_name(&old.path),
                kind,
                in_rio: shown(&old.doc),
                answer,
            });
        }
        plans.push((r, Plan::Replace(old), bytes));
    }
    if !outcome.questions.is_empty() {
        return Ok(outcome);
    }

    for (r, plan, bytes) in plans {
        let (path, state, copy) = match plan {
            Plan::Keep(old) => (old.path.clone(), State::Unchanged, None),
            Plan::Create(path) => {
                save(&path, &bytes, false)?;
                (path, State::New, None)
            }
            Plan::Replace(old) => {
                let copy = keep_copy(&dir, old, time)?;
                // Rio may have saved it in the meantime.
                let link =
                    fs::symlink_metadata(&old.path).map_or(true, |m| !m.file_type().is_file());
                if link || fs::read(&old.path).ok().as_ref() != Some(&old.bytes) {
                    return Err(CHANGED.into());
                }
                save(&old.path, &bytes, true)?;
                (old.path.clone(), State::Updated, Some(copy))
            }
        };
        outcome.written.push(Written {
            name: r.name.clone(),
            file: file_name(&path),
            state,
            copy,
        });
    }
    Ok(outcome)
}

/// Returns nothing if no Rio folder is remembered. `agreed` has the answers to questions of an earlier call.
#[tauri::command]
pub(crate) async fn put_rio_rosters(
    app: AppHandle,
    rosters: Vec<Roster>,
    agreed: Vec<String>,
) -> Result<Option<Outcome>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(root) = remembered_rio_folder(&app)? else {
            return Ok(None);
        };
        let time = chrono::Local::now().format("%Y-%m-%d %H-%M-%S").to_string();
        put(&root, &rosters, &agreed, &time).map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWLS: &str = "8650ac16015b415cbe6bd062ba1b5abf";
    const COMETS: &str = "9cf0ae7aa135419bb2f288bd07de28bf";
    const TIME: &str = "2027-01-01 20-15-00";

    fn roster(id: &str, name: &str) -> Roster {
        let players: Vec<_> = (0..9)
            .map(|i| {
                json!({"CharID":i,"Fielding Position":i,"Batting Hand":0,"Fielding Hand":1,
                    "Superstar":0,"Captain":u8::from(i == 2),"Player ID":format!("{}-0000-4000-8000-00000000000{i}", &id[..8]),
                    "Player Name":format!("Player {i}"),"Jersey Number":i.to_string()})
            })
            .collect();
        serde_json::from_value(json!({"Roster Format":1,"ID":id,"Name":name,"Players":players}))
            .unwrap()
    }
    fn both() -> [Roster; 2] {
        [
            roster(OWLS, "Ironwood Owls"),
            roster(COMETS, "Copper Canyon Comets"),
        ]
    }
    fn states(outcome: &Outcome) -> Vec<State> {
        outcome.written.iter().map(|w| w.state).collect()
    }
    fn read(path: &Path) -> Value {
        serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
    }
    fn files(dir: &Path) -> Vec<String> {
        let mut names: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
    /// What Rio does when somebody edits a roster and selects Save.
    fn edit(path: &Path, change: impl FnOnce(&mut Value)) {
        let mut doc = read(path);
        change(&mut doc);
        fs::write(path, doc.to_string()).unwrap();
    }

    #[test]
    fn first_time_unchanged_and_updated() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");
        let first = put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(states(&first), [State::New, State::New]);
        assert_eq!(
            files(&dir),
            ["Copper Canyon Comets.json", "Ironwood Owls.json"]
        );
        let owls = dir.join("Ironwood Owls.json");
        assert_eq!(read(&owls)["ID"], OWLS);
        assert!(read(&owls).get("Logo").is_none());

        // Rio may write the same file again in its own way: another order, 1.0 instead of 1.
        let text = fs::read_to_string(&owls).unwrap();
        fs::write(&owls, text.replace("\"Captain\": 1", "\"Captain\": 1.0")).unwrap();
        let again = put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(states(&again), [State::Unchanged, State::Unchanged]);
        assert_eq!(files(&dir).len(), 2);

        // After a trade: no question, because nobody changed the file. The old one is kept.
        let mut next = both();
        next[0].players[4].character = 40;
        next[0].logo = Some(7);
        let traded = put(root.path(), &next, &[], TIME).unwrap();
        assert!(traded.questions.is_empty());
        assert_eq!(states(&traded), [State::Updated, State::Unchanged]);
        assert_eq!(read(&owls)["Players"][4]["CharID"], 40);
        let copy = dir.join(traded.written[0].copy.as_ref().unwrap());
        assert_eq!(read(&copy)["Players"][4]["CharID"], 4);
        // Rio reads only the files directly in the folder.
        assert_eq!(
            files(&dir),
            ["Copper Canyon Comets.json", "Ironwood Owls.json", COPIES]
        );
        // Two in the same second do not replace each other.
        put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(files(&dir.join(COPIES)).len(), 2);
    }

    #[test]
    fn a_roster_that_the_player_changed_needs_an_answer() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");
        put(root.path(), &both(), &[], TIME).unwrap();
        let owls = dir.join("Ironwood Owls.json");
        edit(&owls, |doc| doc["Players"][0]["Superstar"] = json!(1));
        let edited = fs::read(&owls).unwrap();
        fs::remove_file(dir.join("Copper Canyon Comets.json")).unwrap();

        let asked = put(root.path(), &both(), &[], TIME).unwrap();
        assert!(asked.written.is_empty());
        assert_eq!(asked.questions.len(), 1);
        assert_eq!(asked.questions[0].kind, Kind::Changed);
        assert_eq!(asked.questions[0].in_rio["Players"][0]["Superstar"], 1);
        // Not even the other club is written before the answer.
        assert_eq!(files(&dir), ["Ironwood Owls.json"]);
        assert_eq!(fs::read(&owls).unwrap(), edited);

        // The answer is for this file only. Another change asks again.
        let answer = [asked.questions[0].answer.clone()];
        edit(&owls, |doc| doc["Players"][1]["Superstar"] = json!(1));
        let asked = put(root.path(), &both(), &answer, TIME).unwrap();
        assert_eq!(asked.questions.len(), 1);

        let answer = [asked.questions[0].answer.clone()];
        let done = put(root.path(), &both(), &answer, TIME).unwrap();
        assert_eq!(states(&done), [State::Updated, State::New]);
        assert_eq!(read(&owls)["Players"][0]["Superstar"], 0);
        let copy = dir.join(done.written[0].copy.as_ref().unwrap());
        assert_eq!(read(&copy)["Players"][1]["Superstar"], 1);
    }

    #[test]
    fn a_renamed_roster_is_found_by_its_id() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");
        put(root.path(), &both(), &[], TIME).unwrap();
        let renamed = dir.join("My Owls.json");
        fs::rename(dir.join("Ironwood Owls.json"), &renamed).unwrap();
        edit(&renamed, |doc| doc["Name"] = json!("My Owls"));
        let asked = put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(asked.questions[0].file, "My Owls.json");
        let answer = [asked.questions[0].answer.clone()];
        put(root.path(), &both(), &answer, TIME).unwrap();
        // One file for each ID. With two, Rio would give one of them a new ID.
        let ids: Vec<_> = scan(&dir)
            .unwrap()
            .iter()
            .map(|f| f.text("ID").to_owned())
            .collect();
        assert_eq!(ids.len(), 2);
        assert_eq!(read(&renamed)["Name"], "Ironwood Owls");
    }

    #[test]
    fn a_roster_with_the_same_name_and_another_id_is_never_replaced_silently() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");
        // Even one from Front Office, for example from another season.
        let mut old = both();
        old[0].id = "0123456789ab4def8123456789abcdef".into();
        old[0].name = "ironwood owls".into();
        put(root.path(), &old, &[], TIME).unwrap();
        let before = fs::read(dir.join("ironwood owls.json")).unwrap();
        let asked = put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(asked.questions[0].kind, Kind::Other);
        assert_eq!(fs::read(dir.join("ironwood owls.json")).unwrap(), before);
        let answer = [asked.questions[0].answer.clone()];
        let done = put(root.path(), &both(), &answer, TIME).unwrap();
        assert_eq!(states(&done), [State::Updated, State::Unchanged]);
        assert_eq!(
            fs::read(dir.join(done.written[0].copy.as_ref().unwrap())).unwrap(),
            before
        );
    }

    #[test]
    fn a_file_that_is_no_roster_keeps_its_name() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("Ironwood Owls.json"), "not a roster").unwrap();
        let done = put(root.path(), &both(), &[], TIME).unwrap();
        assert_eq!(done.written[0].file, "Ironwood Owls (2).json");
        assert_eq!(
            fs::read_to_string(dir.join("Ironwood Owls.json")).unwrap(),
            "not a roster"
        );
    }

    #[cfg(unix)]
    #[test]
    fn links_and_read_only_folders_stop_it() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let dir = root.path().join("Rosters");

        symlink(outside.path(), &dir).unwrap();
        assert_eq!(put(root.path(), &both(), &[], TIME).unwrap_err(), FOLDER);
        fs::remove_file(&dir).unwrap();

        // A link with the name of our file, also if it leads nowhere or to a roster with our ID.
        fs::create_dir(&dir).unwrap();
        let target = outside.path().join("elsewhere.json");
        symlink(&target, dir.join("Ironwood Owls.json")).unwrap();
        for content in [None, Some(serde_json::to_vec(&both()[0]).unwrap())] {
            if let Some(content) = &content {
                fs::write(&target, content).unwrap();
            }
            let error = put(root.path(), &both(), &[], TIME).unwrap_err();
            assert!(error.contains("shortcut"), "{error}");
            assert_eq!(fs::read(&target).ok(), content);
            assert_eq!(files(&dir), ["Ironwood Owls.json"]);
        }
        fs::remove_file(dir.join("Ironwood Owls.json")).unwrap();

        // The copies do not leave the folder either, and without a copy nothing is replaced.
        put(root.path(), &both(), &[], TIME).unwrap();
        symlink(outside.path(), dir.join(COPIES)).unwrap();
        let mut next = both();
        next[0].players[0].superstar = 1;
        assert_eq!(put(root.path(), &next, &[], TIME).unwrap_err(), FOLDER);
        assert_eq!(files(outside.path()), ["elsewhere.json"]);
        assert_eq!(
            read(&dir.join("Ironwood Owls.json"))["Players"][0]["Superstar"],
            0
        );
        fs::remove_file(dir.join(COPIES)).unwrap();

        fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).unwrap();
        let result = put(root.path(), &next, &[], TIME);
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(result.unwrap_err(), DENIED);
        assert_eq!(files(&dir).len(), 2);
    }

    #[test]
    fn hostile_names_never_become_paths() {
        let long = "x".repeat(64);
        let wide = "\u{1F989}".repeat(32);
        for (name, file) in [
            ("../../escape", "Club 8650ac16"),
            ("..\\escape", "Club 8650ac16"),
            ("/etc/owls", "Club 8650ac16"),
            ("C:owls", "Club 8650ac16"),
            ("CON", "Club 8650ac16"),
            ("nul .x", "Club 8650ac16"),
            ("Com1.owls", "Club 8650ac16"),
            ("COM¹", "Club 8650ac16"),
            ("..", "Club 8650ac16"),
            (".hidden", "Club 8650ac16"),
            ("Owls.", "Club 8650ac16"),
            ("Owls\u{202e}nosj", "Club 8650ac16"),
            (&wide, "Club 8650ac16"),
            (&long, &long),
            ("Búhos & Co. 2", "Búhos & Co. 2"),
        ] {
            let root = tempfile::tempdir().unwrap();
            let done = put(root.path(), &[roster(OWLS, name)], &[], TIME).unwrap();
            assert_eq!(done.written[0].file, format!("{file}.json"), "{name}");
            assert_eq!(files(root.path()), ["Rosters"]);
            let written = files(&root.path().join("Rosters"));
            assert_eq!(written, [format!("{file}.json")]);
        }
    }

    #[test]
    fn wrong_values_are_refused_before_anything_is_written() {
        let root = tempfile::tempdir().unwrap();
        let bad: [fn(&mut Roster); 12] = [
            |r| r.name = "two\nlines".into(),
            |r| r.name = "x".repeat(65),
            |r| r.name = " ".into(),
            |r| r.id = "../../../../etc/passwd-----------".into(),
            |r| r.logo = Some(48),
            |r| r.players[0].character = 54,
            |r| r.players[0].position = 1,
            |r| r.players[0].captain = 1,
            |r| r.players[2].captain = 0,
            |r| r.players[3].id = r.players[4].id.clone(),
            |r| r.players[3].number = Some("1234".into()),
            |r| r.players.truncate(8),
        ];
        for (i, change) in bad.iter().enumerate() {
            let mut pair = both();
            change(&mut pair[1]);
            assert_eq!(
                put(root.path(), &pair, &[], TIME).unwrap_err(),
                CHECK,
                "{i}"
            );
        }
        let same = [roster(OWLS, "Owls"), roster(COMETS, "owls")];
        assert!(put(root.path(), &same, &[], TIME).is_err());
        assert!(files(root.path()).is_empty());
        // Nothing else can be added to the file.
        let mut doc = serde_json::to_value(&both()[0]).unwrap();
        doc["Texture Pack"] = json!({"Name":"x"});
        assert!(serde_json::from_value::<Roster>(doc).is_err());
    }
}
