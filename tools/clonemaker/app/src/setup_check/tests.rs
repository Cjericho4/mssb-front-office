use super::*;
use serde_json::json;
use std::time::Duration;

fn temp() -> (tempfile::TempDir, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    (tmp, root)
}

/// A Rio user folder as Rio 2.3.2 leaves it after its first start.
fn rio(root: &Path) -> PathBuf {
    for dir in [
        "HudFiles",
        "StatFiles/MarioSuperstarBaseball",
        "Rosters",
        "Config",
        "GameSettings",
    ] {
        fs::create_dir_all(root.join(dir)).unwrap();
    }
    root.to_owned()
}

fn club(name: &str) -> Value {
    json!({"Roster Format":1,"ID":"0a1b2c3d","Name":name,
        "Bench":[{"CharID":9}],
        "Players":(0..9).map(|i| json!({"CharID":i,"Batting Hand":0,"Fielding Hand":0,
            "Fielding Position":i,"Superstar":0,"Captain":u8::from(i == 0),"Player ID":"x"})).collect::<Vec<_>>()})
}

fn save(root: &Path, file: &str, doc: &Value) {
    fs::write(root.join("Rosters").join(file), doc.to_string()).unwrap();
}

fn rosters(root: &Path, wanted: &Value) -> &'static str {
    compare(wanted, &rio_rosters(root))
}

fn game(path: &Path, version: &str, age: u64) {
    fs::write(path, json!({"GameID":"ab12","Version":version}).to_string()).unwrap();
    File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(SystemTime::now() - Duration::from_secs(age))
        .unwrap();
}

#[test]
fn finds_the_folder_on_every_layout() {
    let (_tmp, root) = temp();
    let at = |p: &str| Some(root.join(p));
    for (os, home, data, documents, expected) in [
        (
            "windows",
            at("u"),
            at("Roaming"),
            at("Documents"),
            vec!["Documents/Project Rio", "Roaming/Project Rio"],
        ),
        (
            "macos",
            at("u"),
            at("Application Support"),
            at("Documents"),
            vec!["Application Support/Project Rio"],
        ),
        (
            "linux",
            at("u"),
            at("share"),
            None,
            vec!["u/.project-rio", "share/project-rio"],
        ),
    ] {
        let places = usual_places(os, None, home, data, documents);
        assert_eq!(
            places,
            expected.iter().map(|p| root.join(p)).collect::<Vec<_>>(),
            "{os}"
        );
        for place in places {
            assert!(!is_rio_folder(&place), "{os}");
            assert_eq!(accept(&place).unwrap_err(), NOT_RIO);
            rio(&place);
            assert_eq!(accept(&place).unwrap(), place, "{os}");
        }
    }
    // Portable: the program's folder has the user folder beside the program.
    let program = root.join("Rio portable");
    rio(&program.join("User"));
    fs::write(program.join("portable.txt"), "").unwrap();
    assert!(is_rio_folder(&accept(&program).unwrap()));
    assert_eq!(accept(&root).unwrap_err(), NOT_RIO);
}

#[test]
fn suggests_what_rio_wrote_down() {
    let (_tmp, root) = temp();
    let (documents, data) = (root.join("Documents"), root.join("Roaming"));
    let places = |noted: PathBuf| {
        let (data, documents) = (Some(data.clone()), Some(documents.clone()));
        usual_places("windows", Some(noted), None, data, documents)
    };
    let usual = [documents.join("Project Rio"), data.join("Project Rio")];
    let other = root.join("Games").join("Rio");
    assert_eq!(
        places(other.clone()),
        [other, usual[0].clone(), usual[1].clone()]
    );
    // Rio's note of the usual place, with a slash at the end
    assert_eq!(
        places(data.join("Project Rio/")),
        [usual[1].clone(), usual[0].clone()]
    );
    // Nothing that depends on where this program was started
    assert_eq!(places("Rio".into()), usual);
    #[cfg(windows)]
    assert_eq!(
        places(r"C:\Users\player\AppData\Roaming/Project Rio/".into())[0].as_os_str(),
        r"C:\Users\player\AppData\Roaming\Project Rio"
    );
    // On Windows this asks the registry. There may be no Rio.
    assert!(noted_by_rio().is_none_or(|p| !p.as_os_str().is_empty()));
}

/// Junctions are refused. OneDrive's marks are not, and a file that it cannot give is never "the same".
#[cfg(windows)]
#[test]
fn junctions_and_cloud_folders() {
    use crate::links::testing::{junction, mark};
    let (_tmp, root) = temp();
    let (real, wanted) = (rio(&root.join("real")), club("Owls"));
    save(&real, "Owls.json", &wanted);
    junction(&root.join("link"), &real);
    assert_eq!(accept(&root.join("link")).unwrap_err(), LINKED);

    let linked = rio(&root.join("linked"));
    fs::remove_dir(linked.join("Rosters")).unwrap();
    junction(&linked.join("Rosters"), &real.join("Rosters"));
    assert_eq!(rosters(&linked, &wanted), "unread");

    let cloud = root.join("cloud");
    for dir in ["HudFiles", "StatFiles"] {
        fs::create_dir_all(cloud.join(dir)).unwrap();
        mark(&cloud.join(dir));
    }
    assert_eq!(accept(&cloud).unwrap(), cloud);

    assert_eq!(rosters(&real, &wanted), "same");
    mark(&real.join("Rosters/Owls.json"));
    assert_eq!(rosters(&real, &wanted), "unread");
    game(&real.join("HudFiles/decoded.hud.json"), "2.3.2", 0);
    mark(&real.join("HudFiles/decoded.hud.json"));
    assert_eq!(last_game(&real).state, "unread");
}

#[cfg(unix)]
#[test]
fn refuses_links() {
    use std::os::unix::fs::symlink;
    let (_tmp, root) = temp();
    let real = rio(&root.join("real"));
    let link = root.join("link");
    symlink(&real, &link).unwrap();
    assert_eq!(accept(&link).unwrap_err(), LINKED);

    // A linked roster: Rio may read it. We do not, and say so.
    let wanted = club("Owls");
    save(&root.join("real"), "Else.json", &club("Herons"));
    fs::write(root.join("outside.json"), wanted.to_string()).unwrap();
    symlink(root.join("outside.json"), real.join("Rosters/Owls.json")).unwrap();
    let mut other = wanted.clone();
    other["ID"] = json!("99");
    assert_eq!(rosters(&real, &other), "unread");

    symlink(
        root.join("outside.json"),
        real.join("HudFiles/decoded.hud.json"),
    )
    .unwrap();
    assert_eq!(last_game(&real).state, "unread");

    fs::remove_dir_all(real.join("Rosters")).unwrap();
    symlink(&root, real.join("Rosters")).unwrap();
    assert_eq!(rosters(&real, &wanted), "unread");

    // A disc behind a link is not read.
    fs::write(root.join("game.iso"), "x").unwrap();
    symlink(root.join("game.iso"), root.join("link.iso")).unwrap();
    let checked = check_disc(&root.join("link.iso"), |_| Ok(true)).unwrap();
    assert_eq!(checked.result, DiscResult::Unread);
}

#[test]
fn remembers_the_folder_until_it_is_gone() {
    let (_tmp, root) = temp();
    let (settings, user) = (root.join("settings"), rio(&root.join("Project Rio")));
    assert!(load(&settings).rio_folder.is_none());
    remember_folder(&settings, user.clone()).unwrap();
    change(&settings, |s| {
        s.disc = Some(Disc {
            path: root.join("game.iso"),
            checked: None,
        })
    })
    .unwrap();
    assert_eq!(load(&settings).rio_folder, Some(user.clone()));
    assert_eq!(disc_view(load(&settings).disc.as_ref()).state, "gone");

    fs::rename(&user, root.join("moved")).unwrap();
    assert!(!is_rio_folder(&load(&settings).rio_folder.unwrap()));

    // A damaged settings file counts as nothing chosen.
    fs::write(settings.join(format!("{SETTINGS}.json")), "{").unwrap();
    assert!(load(&settings).rio_folder.is_none());
}

#[test]
fn version_comes_from_the_newest_game() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    let (hud, games) = (
        root.join("HudFiles/decoded.hud.json"),
        root.join("StatFiles/MarioSuperstarBaseball"),
    );
    assert_eq!(last_game(&root).state, "none");
    // Front Office and Clone Maker write hud.json. It says nothing about Rio.
    fs::write(root.join("HudFiles/hud.json"), "{}").unwrap();
    assert_eq!(last_game(&root).state, "none");

    game(&games.join("decoded.a_1.json"), "2.3.0", 500);
    game(&games.join("decoded.b_2.json"), "2.3.1", 300);
    assert_eq!(last_game(&root).version.as_deref(), Some("2.3.1"));
    game(&hud, "2.3.2", 100);
    assert_eq!(last_game(&root).version.as_deref(), Some("2.3.2"));
    game(&hud, "2.3.2", 400);
    assert_eq!(last_game(&root).version.as_deref(), Some("2.3.1"));

    for bad in ["<b>2.3.2</b>", "", "2.3.2\n/home/somebody"] {
        game(&hud, bad, 0);
        assert_eq!(last_game(&root).state, "unread");
    }
    fs::write(&hud, "{\"Version\":").unwrap();
    assert_eq!(last_game(&root).state, "unread");
    File::create(&hud).unwrap().set_len(64 << 20).unwrap();
    assert_eq!(last_game(&root).state, "unread");
}

#[test]
fn compares_what_rio_plays_with() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    let wanted = club("Ironwood Owls");
    assert_eq!(rosters(&root, &wanted), "missing");

    // Rio sorts the keys, and drops nothing that it does not know.
    let mut saved = wanted.clone();
    saved["Something new"] = json!([1]);
    saved["ID"] = json!("0A1B2C3D");
    saved["Logo"] = json!(7);
    save(&root, "Any name.JSON", &saved);
    assert_eq!(rosters(&root, &wanted), "same");

    // The name alone does not make it the right one.
    let mut hand = wanted.clone();
    hand["Players"][4]["Batting Hand"] = json!(1);
    save(&root, "Any name.JSON", &hand);
    assert_eq!(rosters(&root, &wanted), "different");
    save(&root, "Ironwood Owls.json", &wanted);
    assert_eq!(rosters(&root, &wanted), "both");
    fs::remove_file(root.join("Rosters/Any name.JSON")).unwrap();
    assert_eq!(rosters(&root, &wanted), "same");

    for (path, value) in [
        ("/Players/2/Fielding Hand", json!(1)),
        ("/Players/2/Superstar", json!(1)),
        ("/Players/2/CharID", json!(30)),
        ("/Name", json!("Ironwood Owl")),
    ] {
        let mut changed = wanted.clone();
        *changed.pointer_mut(path).unwrap() = value;
        assert_eq!(rosters(&root, &changed), "different", "{path}");
    }
    let mut logo = wanted.clone();
    logo["Logo"] = json!(3);
    assert_eq!(rosters(&root, &logo), "different");
    save(&root, "Ironwood Owls.json", &logo);
    assert_eq!(rosters(&root, &logo), "same");
}

#[test]
fn skips_what_rio_cannot_read() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    let wanted = club("Owls");
    fs::write(root.join("Rosters/broken.json"), "{").unwrap();
    fs::write(root.join("Rosters/empty.json"), "").unwrap();
    fs::write(root.join("Rosters/Owls.txt"), wanted.to_string()).unwrap();
    fs::create_dir(root.join("Rosters/folder.json")).unwrap();
    File::create(root.join("Rosters/Owls.json"))
        .unwrap()
        .set_len(2 << 20)
        .unwrap();
    assert_eq!(rosters(&root, &wanted), "missing");
    fs::remove_dir_all(root.join("Rosters")).unwrap();
    assert_eq!(rosters(&root, &wanted), "missing");
    fs::write(root.join("Rosters"), "a file").unwrap();
    assert_eq!(rosters(&root, &wanted), "unread");
}

/// The website belongs to strangers.
#[test]
fn a_bad_league_roster_is_never_ready() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    save(&root, "Owls.json", &club("Owls"));
    for (path, value) in [
        ("/Players/3/CharID", json!(54)),
        ("/Players/3/CharID", json!(-1)),
        ("/Players/3/CharID", json!("3")),
        ("/Players/3/Fielding Position", json!(4)),
        ("/Players/3", json!(null)),
        ("/Players/3", json!({})),
        ("/Players/3/Captain", json!(1)),
        ("/Players/0/Captain", json!(0)),
        ("/Players", json!([])),
        ("/Name", json!(" ")),
        ("/Name", json!(5)),
        ("/Roster Format", json!(2)),
    ] {
        let mut bad = club("Owls");
        *bad.pointer_mut(path).unwrap() = value.clone();
        assert_eq!(rosters(&root, &bad), "incomplete", "{path} {value}");
    }
    for bad in [json!(null), json!([]), json!("x")] {
        assert_eq!(rosters(&root, &bad), "incomplete");
    }
}

#[test]
fn notices_old_codes_and_packs() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    let settings = root.join("Config");
    let see = |settings: &Path| {
        let seen = look(&root, settings, &[]);
        (seen.old_code, seen.old_pack)
    };
    assert_eq!(see(&settings), (Some(false), Some(false)));

    let code = root.join("GameSettings/GYQE01.ini");
    let hook = "[Gecko]\n$Textures\nC20C0770 00000001\n60000000 00000000\n";
    fs::write(&code, hook).unwrap();
    assert_eq!(see(&settings), (Some(false), Some(false)));
    fs::write(&code, format!("{hook}[Gecko_Enabled]\n$Textures\n")).unwrap();
    assert_eq!(see(&settings), (Some(true), Some(false)));
    fs::write(
        &code,
        "[Gecko]\n$Other\n04000000 00000000\n[Gecko_Enabled]\n$Other\n",
    )
    .unwrap();

    let pack = |on, names| {
        format!("[Settings]\nHiresTextures = {on}\nTexturePacksActiveBaseball = {names}\n")
    };
    let gfx = settings.join("GFX.ini");
    for (on, names, expected) in [
        ("True", "Ballpark|League 0123", true),
        ("True", "Ballpark", false),
        ("False", "League 0123", false),
    ] {
        fs::write(&gfx, pack(on, names)).unwrap();
        assert_eq!(see(&settings), (Some(false), Some(expected)), "{names}");
    }

    // On Linux the settings can be in another place.
    let (data, config) = (root.join("share"), root.join("config"));
    let apart = Some((data.clone(), config.clone()));
    assert_eq!(rio_settings(&root, apart.clone()), settings);
    let other = rio_settings(&data.join("project-rio"), apart);
    assert_eq!(other, config.join("project-rio"));
    fs::create_dir_all(&other).unwrap();
    fs::write(other.join("GFX.ini"), pack("True", "League 0123")).unwrap();
    assert_eq!(see(&other), (Some(false), Some(true)));

    File::create(&gfx).unwrap().set_len(64 << 20).unwrap();
    assert_eq!(see(&settings), (None, None));
}

fn disc_file(path: &Path, id: &[u8; 6]) {
    let mut bytes = vec![0; 4096];
    bytes[..6].copy_from_slice(id);
    bytes[28..32].copy_from_slice(&[0xC2, 0x33, 0x9F, 0x3D]);
    fs::write(path, bytes).unwrap();
}

#[test]
fn tells_discs_apart() {
    let (_tmp, root) = temp();
    let iso = root.join("game.iso");
    let never = |_: &mut File| -> std::io::Result<bool> { panic!("read a wrong disc to the end") };
    assert!(check_disc(&iso, never).is_none());
    for (id, expected) in [
        (b"GYQP01", DiscResult::Region),
        (b"GYQJ01", DiscResult::Region),
        (b"GALE01", DiscResult::Other),
    ] {
        disc_file(&iso, id);
        assert_eq!(check_disc(&iso, never).unwrap().result, expected);
    }
    for packed in [&b"RVZ\x01"[..], &b"CISO".repeat(100)[..], b""] {
        fs::write(&iso, packed).unwrap();
        assert_eq!(check_disc(&iso, never).unwrap().result, DiscResult::Packed);
    }
    assert_eq!(check_disc(&root, never).unwrap().result, DiscResult::Unread);

    disc_file(&iso, b"GYQE01");
    let result = |answer| check_disc(&iso, |_| answer).unwrap().result;
    assert_eq!(result(Ok(true)), DiscResult::Original);
    assert_eq!(result(Ok(false)), DiscResult::Changed);
    assert_eq!(
        result(Err(ErrorKind::PermissionDenied.into())),
        DiscResult::Unread
    );
    // The real check
    assert_eq!(
        check_disc(&iso, rio_disc::is_original).unwrap().result,
        DiscResult::Changed
    );
    // A file that changes while it is read
    let moving = check_disc(&iso, |_| {
        fs::write(&iso, "x").unwrap();
        Ok(true)
    });
    assert_eq!(moving.unwrap().result, DiscResult::Unread);
}

#[test]
fn reads_a_disc_once() {
    let (_tmp, root) = temp();
    let path = root.join("game.iso");
    assert_eq!(disc_view(None).state, "none");
    disc_file(&path, b"GYQE01");
    let mut disc = Disc {
        path: path.clone(),
        checked: None,
    };
    assert_eq!(disc_view(Some(&disc)).state, "unchecked");
    disc.checked = check_disc(&path, |_| Ok(true));
    let stored: Disc = serde_json::from_slice(&serde_json::to_vec(&disc).unwrap()).unwrap();
    let view = disc_view(Some(&stored));
    assert_eq!(view.state, "original");
    assert_eq!(view.name.as_deref(), Some("game.iso"));

    fs::write(&path, "another file").unwrap();
    assert_eq!(disc_view(Some(&stored)).state, "unchecked");
    fs::remove_file(&path).unwrap();
    assert_eq!(disc_view(Some(&stored)).state, "gone");
}

/// The whole check leaves the Rio folder as it was.
#[test]
fn only_reads() {
    let (_tmp, root) = temp();
    let root = rio(&root);
    save(&root, "Owls.json", &club("Owls"));
    game(&root.join("HudFiles/decoded.hud.json"), "2.3.2", 60);
    let list = |dir: &Path| {
        let mut all = Vec::new();
        let mut open = vec![dir.to_owned()];
        while let Some(dir) = open.pop() {
            for entry in fs::read_dir(dir).unwrap() {
                // Ask the file itself. On Windows, the listing of a folder can show an older time.
                let path = entry.unwrap().path();
                let meta = fs::symlink_metadata(&path).unwrap();
                let bytes = meta.is_file().then(|| fs::read(&path).unwrap());
                all.push((path.clone(), bytes, meta.modified().unwrap()));
                if meta.is_dir() {
                    open.push(path);
                }
            }
        }
        all.sort();
        all
    };
    let before = list(&root);
    let seen = look(&root, &root.join("Config"), &[club("Owls"), club("Herons")]);
    assert_eq!(seen.rosters, ["same", "different"]);
    assert!(seen.rosters_folder);
    assert_eq!(list(&root), before);
}
