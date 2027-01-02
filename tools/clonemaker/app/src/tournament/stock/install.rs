//! Publish a complete verified pack before replacing the resume HUD.
use super::{build, message, publish, save_pack, Destination, Input, Summary};
use std::{collections::BTreeMap, fs, io::ErrorKind, path::Path};

pub(crate) fn install(
    input: Input,
    base: &Path,
    rio_user_folder: &Path,
) -> Result<Summary, String> {
    let menu = input.lineup.menu();
    let identity = if menu {
        &input.expected_lineup_sha256
    } else {
        &input.expected_hud_sha256
    };
    for expected in [identity, &input.expected_pack_sha256] {
        if !expected.as_deref().is_some_and(|s| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        }) {
            return Err(
                "Install only a received matchup with both full SHA-256 fingerprints.".into(),
            );
        }
    }
    let destination = if menu {
        Destination::Menu(rio_user_folder)
    } else {
        Destination::Profile(Profile::capture(rio_user_folder)?)
    };
    build(input, base, destination)
}

pub(super) fn publish_menu(
    root: &Path,
    name: &str,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<String, String> {
    let _lock = lock_profile(root)?;
    let action = publish_pack(root, name, files)?;
    Ok(format!("{action} {name}. The existing HUD is unchanged. Disable conflicting packs and apply {name} in Rio’s Texture Pack Manager. {}",super::MENU_GUIDE))
}

pub(super) fn metadata(path: &Path) -> Result<Option<fs::Metadata>, String> {
    let m = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(message(e)),
    };
    if crate::links::is_link(&m) {
        return Err(format!(
            "Use a local path without links. Check {}.",
            path.display()
        ));
    }
    Ok(Some(m))
}

pub(super) fn directory(path: &Path) -> Result<(), String> {
    if !metadata(path)?.is_some_and(|m| m.is_dir()) {
        return Err(format!(
            "Choose the Project Rio user folder. Missing directory {}.",
            path.display()
        ));
    }
    Ok(())
}

fn profile(root: &Path) -> Result<(), String> {
    if !crate::season_reports::local_profile_path(root) {
        return Err("Choose a Project Rio user folder on a local drive.".into());
    }
    for path in root.ancestors().filter(|p| p.is_absolute()) {
        directory(path)?;
    }
    for name in ["Config", "HudFiles", "TexturePacks"] {
        directory(&root.join(name))?;
    }
    let hud = root.join("HudFiles/hud.json");
    if metadata(&hud)?.is_some_and(|m| !m.is_file()) {
        return Err("The existing hud.json must be a regular file.".into());
    }
    Ok(())
}

fn check_pack(path: &Path, files: &BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    let conflict = || {
        format!(
            "{} differs from the received pack. Leave it intact and resolve the conflict first.",
            path.display()
        )
    };
    directory(path)?;
    let mut count = 0;
    for item in fs::read_dir(path).map_err(message)? {
        let entry = item.map_err(message)?;
        let name = entry.file_name();
        let expected = name
            .to_str()
            .and_then(|k| files.get(k))
            .ok_or_else(conflict)?;
        let file = entry.path();
        if !metadata(&file)?.is_some_and(|m| m.is_file() && m.len() == expected.len() as u64)
            || fs::read(file).map_err(message)? != *expected
        {
            return Err(conflict());
        }
        count += 1;
    }
    if count != files.len() {
        return Err(conflict());
    }
    Ok(())
}

fn publish_pack(
    root: &Path,
    name: &str,
    files: &BTreeMap<String, Vec<u8>>,
) -> Result<&'static str, String> {
    profile(root)?;
    let target = root.join("TexturePacks").join(name);
    let action = if metadata(&target)?.is_some() {
        check_pack(&target, files)?;
        "Reused"
    } else {
        // Keep incomplete files outside the directories scanned by Rio.
        let stage = tempfile::Builder::new()
            .prefix(".stock-")
            .tempdir_in(root)
            .map_err(message)?;
        save_pack(stage.path(), files)?;
        profile(root)?;
        publish(stage.path(), &target)?;
        "Installed"
    };
    Ok(action)
}

const LOCK: &str = ".league-desk-install.lock";

pub(super) struct Profile<'a> {
    pub(super) root: &'a Path,
    previous: Option<String>,
}

fn hud_digest(root: &Path) -> Result<Option<String>, String> {
    profile(root)?;
    let path = root.join("HudFiles/hud.json");
    match fs::File::open(path) {
        Ok(mut file) => super::hash(&mut file).map(Some),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(message(e)),
    }
}

// Keep one stable lock file. Removing it on unlock can split waiters between two inodes.
fn lock_profile(root: &Path) -> Result<fs::File, String> {
    profile(root)?;
    let path = root.join(LOCK);
    if metadata(&path)?.is_some_and(|m| !m.is_file() || m.len() != 0) {
        return Err("The profile lock must be an empty regular file.".into());
    }
    let mut options = fs::OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(rustix::fs::OFlags::NOFOLLOW.bits() as i32);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.share_mode(3).custom_flags(0x0020_0000);
    }
    let file = options.open(&path).map_err(message)?;
    if !metadata(&path)?.is_some_and(|m| m.is_file() && m.len() == 0) {
        return Err("The profile lock changed. Check the Rio folder.".into());
    }
    file.try_lock().map_err(|e| {
        format!("Could not lock this Rio profile. Close other installers and retry. {e}")
    })?;
    Ok(file)
}

impl<'a> Profile<'a> {
    fn capture(root: &'a Path) -> Result<Self, String> {
        Ok(Self {
            root,
            previous: hud_digest(root)?,
        })
    }

    fn recheck(&self) -> Result<(), String> {
        if hud_digest(self.root)? != self.previous {
            return Err(
                "The HUD changed during the build. Check the new HUD before retrying.".into(),
            );
        }
        Ok(())
    }

    pub(super) fn publish_received(
        &self,
        name: &str,
        files: &BTreeMap<String, Vec<u8>>,
        hud: &[u8],
    ) -> Result<String, String> {
        let _lock = lock_profile(self.root)?;
        self.recheck()?;
        let action = publish_pack(self.root, name, files)?;
        self.finish(action, name, hud)
    }

    fn finish(&self, action: &str, name: &str, hud: &[u8]) -> Result<String, String> {
        let status=self.recheck()
            .and_then(|()|crate::rio_teams::install(&self.root.join("HudFiles"),hud))
            .map_err(|e|format!("{action} {name}. The pack remains in TexturePacks. HUD installation failed. {e}"))?;
        Ok(format!("{action} {name}. {status} Disable conflicting packs and apply {name} in Rio's Texture Pack Manager."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn publish_received(
        root: &Path,
        name: &str,
        files: &BTreeMap<String, Vec<u8>>,
        hud: &[u8],
    ) -> Result<String, String> {
        Profile::capture(root)?.publish_received(name, files, hud)
    }

    fn fixture() -> (tempfile::TempDir, PathBuf, BTreeMap<String, Vec<u8>>) {
        let temp = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(temp.path()).unwrap().join("Rio");
        fs::create_dir(&root).unwrap();
        for dir in ["Config", "HudFiles", "TexturePacks"] {
            fs::create_dir(root.join(dir)).unwrap();
        }
        fs::write(root.join("HudFiles/hud.json"), [0, 0xff, 13, 10]).unwrap();
        let files = BTreeMap::from([
            ("pack.json".into(), b"{}".to_vec()),
            ("image.png".into(), vec![7]),
        ]);
        (temp, root, files)
    }

    #[test]
    fn refuses_missing_directories_and_nonfiles() {
        let (_tmp, root, files) = fixture();
        for dir in ["Config", "HudFiles", "TexturePacks"] {
            fs::rename(root.join(dir), root.join("other")).unwrap();
            assert!(publish_received(&root, "League", &files, b"new").is_err());
            fs::rename(root.join("other"), root.join(dir)).unwrap();
        }
        fs::rename(root.join("HudFiles/hud.json"), root.join("original")).unwrap();
        fs::create_dir(root.join("HudFiles/hud.json")).unwrap();
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        assert!(!root.join("TexturePacks/League").exists());
    }

    #[test]
    fn resume_after_pack_only_preserves_the_previous_hud() {
        let (_tmp, root, files) = fixture();
        let path = root.join("HudFiles/hud.json");
        assert_eq!(publish_pack(&root, "League", &files).unwrap(), "Installed");
        assert_eq!(fs::read(&path).unwrap(), [0, 0xff, 13, 10]);
        let status = publish_received(&root, "League", &files, b"new").unwrap();
        assert!(status.contains("Reused") && status.contains("before-clone-maker-"));
        assert_eq!(fs::read(&path).unwrap(), b"new");
        let backups: Vec<_> = fs::read_dir(root.join("HudFiles"))
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| p != &path)
            .collect();
        assert_eq!(backups.len(), 1);
        assert_eq!(fs::read(&backups[0]).unwrap(), [0, 0xff, 13, 10]);
    }

    #[test]
    fn incomplete_changed_and_extra_files_block_hud_replacement() {
        let (_tmp, root, files) = fixture();
        let pack = root.join("TexturePacks/League");
        fs::create_dir(&pack).unwrap();
        let blocked = || {
            assert!(publish_received(&root, "League", &files, b"new").is_err());
            assert_eq!(
                fs::read(root.join("HudFiles/hud.json")).unwrap(),
                [0, 0xff, 13, 10]
            );
            assert_eq!(fs::read_dir(root.join("HudFiles")).unwrap().count(), 1);
        };
        blocked();
        fs::write(pack.join("pack.json"), b"{}").unwrap();
        fs::write(pack.join("image.png"), [8]).unwrap();
        blocked();
        assert_eq!(fs::read(pack.join("image.png")).unwrap(), [8]);
        fs::write(pack.join("image.png"), [7]).unwrap();
        fs::write(pack.join("extra"), []).unwrap();
        blocked();
    }

    #[cfg(windows)]
    #[test]
    fn refuses_junctions_and_accepts_cloud_folders() {
        use crate::links::testing::{junction, mark};
        let (tmp, root, files) = fixture();
        let alias = fs::canonicalize(tmp.path()).unwrap().join("alias");
        junction(&alias, &root);
        assert!(publish_received(&alias, "League", &files, b"new").is_err());
        let (packs, real) = (root.join("TexturePacks"), root.join("real"));
        fs::rename(&packs, &real).unwrap();
        junction(&packs, &real);
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        assert_eq!(fs::read_dir(&real).unwrap().count(), 0);
        fs::remove_dir(&packs).unwrap();
        fs::rename(&real, &packs).unwrap();

        // OneDrive marks folders, and that is no link.
        mark(&root.join("Config"));
        profile(&root).unwrap();
        publish_received(&root, "League", &files, b"new").unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_links_even_to_identical_files() {
        use std::os::unix::fs::symlink;
        let (tmp, root, files) = fixture();
        let alias = tmp.path().join("alias");
        symlink(&root, &alias).unwrap();
        assert!(publish_received(&alias, "League", &files, b"new").is_err());
        for item in ["Config", "HudFiles", "TexturePacks", "HudFiles/hud.json"] {
            let path = root.join(item);
            let saved = tmp.path().join("real");
            fs::rename(&path, &saved).unwrap();
            symlink(&saved, &path).unwrap();
            assert!(publish_received(&root, "League", &files, b"new").is_err());
            fs::remove_file(&path).unwrap();
            fs::rename(&saved, &path).unwrap();
        }
        let target = root.join("TexturePacks/League");
        let external = tmp.path().join("external");
        fs::create_dir(&external).unwrap();
        save_pack(&external, &files).unwrap();
        symlink(&external, &target).unwrap();
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        fs::remove_file(&target).unwrap();
        fs::create_dir(&target).unwrap();
        for name in files.keys() {
            symlink(external.join(name), target.join(name)).unwrap();
        }
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        assert_eq!(
            fs::read(root.join("HudFiles/hud.json")).unwrap(),
            [0, 0xff, 13, 10]
        );
    }

    #[test]
    fn only_one_writer_per_profile() {
        let (_tmp, root, files) = fixture();
        let (_other, second, _) = fixture();
        let guard = lock_profile(&root).unwrap();
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        assert!(!root.join("TexturePacks/League").exists());
        assert!(publish_received(&second, "League", &files, b"new").is_ok());
        drop(guard);
        assert!(publish_received(&root, "League", &files, b"new").is_ok());
    }

    #[test]
    fn detect_changed_missing_and_new_hud_before_pack_publication() {
        let (_tmp, root, files) = fixture();
        let old = Profile::capture(&root).unwrap();
        let hud = root.join("HudFiles/hud.json");
        fs::write(&hud, b"ABCD").unwrap();
        assert!(old
            .publish_received("League", &files, b"new")
            .unwrap_err()
            .contains("HUD changed"));
        fs::remove_file(&hud).unwrap();
        assert!(old.publish_received("League", &files, b"new").is_err());
        let absent = Profile::capture(&root).unwrap();
        fs::write(&hud, b"resume").unwrap();
        assert!(absent.publish_received("League", &files, b"new").is_err());
        assert_eq!(fs::read(&hud).unwrap(), b"resume");
        assert!(!root.join("TexturePacks/League").exists());
    }

    #[test]
    fn retained_pack_is_reported_if_hud_changes_during_staging() {
        let (_tmp, root, files) = fixture();
        let old = Profile::capture(&root).unwrap();
        let _guard = lock_profile(&root).unwrap();
        let action = publish_pack(&root, "League", &files).unwrap();
        let hud = root.join("HudFiles/hud.json");
        fs::write(&hud, b"resume").unwrap();
        let issue = old.finish(action, "League", b"new").unwrap_err();
        assert!(
            issue.contains("Installed League")
                && issue.contains("remains")
                && issue.contains("HUD changed")
        );
        assert_eq!(fs::read(hud).unwrap(), b"resume");
        check_pack(&root.join("TexturePacks/League"), &files).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn refuses_link_as_lock_file() {
        let (tmp, root, files) = fixture();
        let other = tmp.path().join("other");
        fs::write(&other, []).unwrap();
        std::os::unix::fs::symlink(other, root.join(LOCK)).unwrap();
        assert!(publish_received(&root, "League", &files, b"new").is_err());
        assert!(!root.join("TexturePacks/League").exists());
    }
}
