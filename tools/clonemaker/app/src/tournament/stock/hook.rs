//! Inspect the saved Rio profile. NetPlay can replace the local code list at launch.
use super::install::{directory, metadata};
use sha2::{Digest, Sha256};
use std::{fs, path::Path};

pub(crate) const CODE: &str = include_str!("league-player-textures.txt");
pub(super) const FILE: &str = "League-Player-Textures.txt";

pub(super) fn digest() -> String {
    format!("{:x}", Sha256::digest(CODE))
}

fn config(root: &Path, folder: &str, file: &str) -> Result<String, String> {
    let dir = root.join(folder);
    if metadata(&dir)?.is_none() {
        return Ok(String::new());
    }
    directory(&dir)?;
    let path = dir.join(file);
    let Some(m) = metadata(&path)? else {
        return Ok(String::new());
    };
    if !m.is_file() || m.len() > 4 * 1024 * 1024 {
        return Err(format!(
            "Check {file}. Select a regular Rio configuration file under 4 MiB."
        ));
    }
    fs::read_to_string(path)
        .map_err(|_| format!("Cannot read {file}. Close Rio and check the selected profile."))
}

/// Rio merges these files for the USA revision 0 disc. Later files take priority.
const GAME_FILES: [&str; 4] = ["G.ini", "GYQ.ini", "GYQE01.ini", "GYQE01r0.ini"];
const GRAPHICS_FILE: &str = "GFX.ini";

/// Earlier player codes use the same hook with different texture names.
const OTHER_CODES: [(&str, &str); 2] = [
    (
        "11-line",
        "ca60dc488a5a1dd8a28e7165bbf8f228acbdcc650f7cce2d11debc5cce3a0bd0",
    ),
    (
        "32-line",
        "a8aefef5496227bcd1622480be1b5ab6492d8770722fdf8f6e8747538a9bb9da",
    ),
];

struct Line {
    file: &'static str,
    section: String,
    text: String,
}

/// Follow Common::IniFile. Text after a section name is ignored. A semicolon does not start a comment.
fn ini(file: &'static str, text: &str) -> Vec<Line> {
    let mut section = None;
    let mut out = Vec::new();
    for raw in text.trim_start_matches('\u{feff}').lines() {
        if let Some(head) = raw.strip_prefix('[') {
            if let Some((name, _)) = head.split_once(']') {
                section = Some(name.to_owned());
            }
        } else if let Some(name) = section.as_ref().filter(|_| !raw.trim().is_empty()) {
            out.push(Line {
                file,
                section: name.clone(),
                text: raw.trim().to_owned(),
            });
        }
    }
    out
}

fn game_settings(root: &Path) -> Result<Vec<Line>, String> {
    let mut merged = Vec::new();
    for file in GAME_FILES {
        merged.extend(ini(file, &config(root, "GameSettings", file)?));
    }
    Ok(merged)
}

fn section<'a>(all: &'a [Line], name: &'a str) -> impl Iterator<Item = &'a Line> {
    all.iter()
        .filter(move |l| l.section.eq_ignore_ascii_case(name) && !l.text.starts_with('#'))
}

struct Code<'a> {
    file: &'static str,
    name: &'a str,
    enabled: bool,
    body: Vec<&'a str>,
}

/// Follow Gecko::ReadLines, then Gecko_Enabled and Gecko_Disabled.
fn active_codes(all: &[Line]) -> Vec<Code<'_>> {
    let mut codes: Vec<Code> = Vec::new();
    for l in section(all, "Gecko") {
        let text = l.text.as_str();
        // Rio reads a leading plus sign as an enabled code and skips the next character.
        let title = text
            .strip_prefix('$')
            .or_else(|| text.strip_prefix('+').map(|t| t.get(1..).unwrap_or("")));
        if let Some(title) = title {
            codes.push(Code {
                file: l.file,
                name: title.split('[').next().unwrap_or_default().trim(),
                enabled: text.starts_with('+'),
                body: Vec::new(),
            });
        } else if !text.starts_with('*') && !text.contains('=') {
            if let Some(code) = codes.last_mut() {
                code.body.push(text);
            }
        }
    }
    for (list, enabled) in [("Gecko_Enabled", true), ("Gecko_Disabled", false)] {
        for l in section(all, list) {
            for code in codes
                .iter_mut()
                .filter(|c| l.text.strip_prefix('$') == Some(c.name))
            {
                code.enabled = enabled;
            }
        }
    }
    codes.retain(|c| c.enabled && !c.name.is_empty());
    codes
}

fn player_hook(line: &str) -> bool {
    let address = line.split_whitespace().next().unwrap_or_default();
    let digits = address.trim_start_matches("0x").trim_start_matches("0X");
    matches!(
        u32::from_str_radix(digits, 16),
        Ok(0xC20C_0770 | 0xC201_7814)
    )
}

fn local_code(all: &[Line]) -> Result<bool, String> {
    let mut found = false;
    for code in active_codes(all) {
        if !code.body.iter().any(|l| player_hook(l)) {
            continue;
        }
        let body = code.body.join("\n").to_ascii_uppercase() + "\n";
        let exact = body.lines().eq(CODE.lines());
        if exact && !found {
            found = true;
            continue;
        }
        let digest = format!("{:x}", Sha256::digest(&body));
        let reason = if exact {
            "The 65-line code is enabled more than once.".to_owned()
        } else if let Some((name, _)) = OTHER_CODES.iter().find(|(_, d)| *d == digest) {
            format!("The {name} player code needs a different texture pack.")
        } else {
            "The enabled code differs from the supplied 65 lines.".to_owned()
        };
        return Err(format!("Conflicting texture code in GameSettings/{}. {reason} Disable the old or duplicate code in Rio. For a private rehearsal use only the supplied 65 lines.",code.file));
    }
    Ok(found)
}

/// Game files can replace a value from GFX.ini.
fn graphics_setting<'a>(all: &'a [Line], key: &str) -> Option<(&'static str, &'a str)> {
    all.iter()
        .filter(|l| {
            if l.file == GRAPHICS_FILE {
                l.section.eq_ignore_ascii_case("Settings")
            } else {
                ["Video_Settings", "Graphics.Settings"].contains(&l.section.as_str())
            }
        })
        .filter_map(|l| Some((l.file, l.text.split_once('=')?)))
        .filter(|(_, (k, _))| k.trim().eq_ignore_ascii_case(key))
        .map(|(file, (_, v))| (file, v.trim().trim_matches('"')))
        .next_back()
}

fn check_graphics(all: &[Line], name: &str) -> Result<(), String> {
    let source = |file: &str| {
        if file == GRAPHICS_FILE {
            String::new()
        } else {
            format!(" GameSettings/{file} overrides Config/{GRAPHICS_FILE}. Remove that entry.")
        }
    };
    let (file, load) = graphics_setting(all, "HiresTextures").unwrap_or((GRAPHICS_FILE, ""));
    if !(load.eq_ignore_ascii_case("true") || load == "1") {
        return Err(format!(
            "Turn on Load Custom Textures in Rio and apply the change.{}",
            source(file)
        ));
    }
    let (file, packs) =
        graphics_setting(all, "TexturePacksActiveBaseball").unwrap_or((GRAPHICS_FILE, ""));
    let active: Vec<_> = packs.split('|').filter(|s| !s.is_empty()).collect();
    if active.first() != Some(&name) || active.iter().skip(1).any(|p| p.starts_with("League ")) {
        return Err(format!("In Rio’s baseball texture manager, put {name} first, deactivate other League packs and apply the change.{}",source(file)));
    }
    Ok(())
}

pub(super) fn check_code(root: &Path) -> Result<bool, String> {
    local_code(&game_settings(root)?)
}

pub(super) fn graphics(root: &Path, name: &str) -> Result<(), String> {
    let mut all = ini(GRAPHICS_FILE, &config(root, "Config", GRAPHICS_FILE)?);
    all.extend(game_settings(root)?);
    check_graphics(&all, name)
}

/// What older ways to start a league game left switched on: a texture code, a League texture pack.
/// `settings` is the folder with GFX.ini, which is outside the user folder on some Linux systems.
pub(crate) fn leftovers(root: &Path, settings: &Path) -> Result<(bool, bool), String> {
    let games = game_settings(root)?;
    let code = active_codes(&games)
        .iter()
        .any(|c| c.body.iter().any(|l| player_hook(l)));
    let (Some(parent), Some(name)) = (
        settings.parent(),
        settings.file_name().and_then(|n| n.to_str()),
    ) else {
        return Err("Check the folder with Rio's settings.".into());
    };
    let mut all = ini(GRAPHICS_FILE, &config(parent, name, GRAPHICS_FILE)?);
    all.extend(games);
    let on = graphics_setting(&all, "HiresTextures")
        .is_some_and(|(_, v)| v.eq_ignore_ascii_case("true") || v == "1");
    let pack = graphics_setting(&all, "TexturePacksActiveBaseball")
        .is_some_and(|(_, v)| v.split('|').any(|p| p.starts_with("League ")));
    Ok((code, on && pack))
}

pub(crate) fn preflight(root: &Path, name: &str, rehearsal: bool) -> Result<(), String> {
    if rehearsal && !check_code(root)? {
        return Err("The saved Rio profile has no active Front Office texture code. For this private rehearsal enable the supplied 65 lines and save the settings on both machines.".into());
    }
    graphics(root, name)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_published_code() {
        assert_eq!(CODE.lines().count(), 65);
        assert_eq!(
            digest(),
            "80d7072480d5b6d1e6ec6a9ce2729ba954952e97c91cb48bafaa4ffcf0058f39"
        );
    }
    #[test]
    fn check_enabled_bodies_not_labels() {
        let read = |text: &str| local_code(&ini("GYQE01.ini", text));
        let base=format!("[Gecko]\r\n$Local [League]\r\n*note\r\n{}$Old\nC2017814 0000001F\n[Gecko_Enabled]\n$Local\n",CODE.to_lowercase().replace('\n',"\r\n"));
        assert!(read(&base).unwrap());
        assert!(!read(&format!("{base}[Gecko_Disabled]\n$Local\n")).unwrap());
        assert!(read(&base.replace("00000040", "00000041")).is_err());
        assert!(read(&format!("{base}$Old")).is_err());
        assert!(read(&base.replace("c2017814", "c20c0770")).is_err());
        assert!(read(&format!("{base}[Gecko]\n$Local\n{CODE}")).is_err());
    }
    fn profile() -> (tempfile::TempDir, std::path::PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        for dir in ["Config", "GameSettings"] {
            fs::create_dir(root.join(dir)).unwrap();
        }
        fs::write(
            root.join("GameSettings/GYQE01.ini"),
            format!("[Gecko]\n$Desk\n{CODE}[Gecko_Enabled]\n$Desk\n"),
        )
        .unwrap();
        fs::write(
            root.join("Config/GFX.ini"),
            "[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = League abc\n",
        )
        .unwrap();
        (tmp, root)
    }

    #[test]
    fn older_code_in_any_merged_game_file_conflicts() {
        let (_tmp, root) = profile();
        preflight(&root, "League abc", true).unwrap();
        let old = "[Gecko]\n$Old\nC2017814 0000001F\n[Gecko_Enabled]\n$Old\n";
        for file in ["G.ini", "GYQ.ini", "GYQE01r0.ini"] {
            let path = root.join("GameSettings").join(file);
            fs::write(&path, old).unwrap();
            let issue = preflight(&root, "League abc", true).unwrap_err();
            assert!(
                issue.contains("Conflicting") && issue.contains(file),
                "{issue}"
            );
            fs::write(&path, old.replace("[Gecko_Enabled]", "[Gecko_Disabled]")).unwrap();
            preflight(&root, "League abc", true).unwrap();
            fs::remove_file(&path).unwrap();
        }
        // Rio ignores other revisions.
        fs::write(root.join("GameSettings/GYQE01r1.ini"), old).unwrap();
        preflight(&root, "League abc", true).unwrap();
        // A later file can disable a code or define the body for an earlier selection.
        let later = root.join("GameSettings/GYQE01r0.ini");
        fs::write(&later, "[Gecko_Disabled]\n$Desk\n").unwrap();
        assert!(preflight(&root, "League abc", true).is_err());
        fs::write(&later, format!("[Gecko]\n$Desk\n{CODE}")).unwrap();
        fs::write(
            root.join("GameSettings/GYQE01.ini"),
            "[Gecko_Enabled]\n$Desk\n",
        )
        .unwrap();
        preflight(&root, "League abc", true).unwrap();
    }

    #[test]
    fn enabled_titles_and_stray_lines_follow_rio() {
        let (_tmp, root) = profile();
        let path = root.join("GameSettings/GYQE01.ini");
        let base = fs::read_to_string(&path).unwrap();
        let blocked = |text: String| {
            fs::write(&path, text).unwrap();
            assert!(preflight(&root, "League abc", true).is_err());
        };
        // A plus sign enables the code without an entry in Gecko_Enabled.
        blocked(format!(
            "[Gecko]\n$Unused\n04000000 00000000\n+$Old\nC2017814 0000001F\n{base}"
        ));
        // Rio reads a semicolon line as part of the code.
        blocked(base.replacen("$Desk\n", "$Desk\n; note\n", 1));
        // Rio does not trim a selected name.
        blocked(base.replace("[Gecko_Enabled]\n$Desk", "[Gecko_Enabled]\n$ Desk"));
        fs::write(&path, format!("[Gecko]\n+$Desk [League]\n{CODE}")).unwrap();
        preflight(&root, "League abc", true).unwrap();
        fs::write(
            &path,
            base.replace("[Gecko_Enabled]", "[Gecko_Enabled] saved"),
        )
        .unwrap();
        preflight(&root, "League abc", true).unwrap();
    }

    #[test]
    fn game_files_override_the_graphics_settings() {
        let (_tmp, root) = profile();
        for file in ["G.ini", "GYQ.ini", "GYQE01r0.ini"] {
            let path = root.join("GameSettings").join(file);
            for section in ["Video_Settings", "Graphics.Settings"] {
                for value in [
                    "HiresTextures = False",
                    "TexturePacksActiveBaseball = League other|League abc",
                ] {
                    fs::write(&path, format!("[{section}]\n{value}\n")).unwrap();
                    let issue = preflight(&root, "League abc", false).unwrap_err();
                    assert!(issue.contains(file), "{issue}");
                }
            }
            fs::write(&path, "[Settings]\nHiresTextures = False\n").unwrap();
            preflight(&root, "League abc", false).unwrap();
            fs::remove_file(&path).unwrap();
        }
    }

    #[test]
    fn detect_stale_pack_order_and_disabled_loading() {
        let config =
            "[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = League abc|Ballpark\n";
        assert!(check_graphics(&ini(GRAPHICS_FILE, config), "League abc").is_ok());
        for bad in [
            "League other",
            "League abc|League other",
            "Old|League abc",
            "League abc|League abc",
        ] {
            assert!(check_graphics(
                &ini(GRAPHICS_FILE, &config.replace("League abc|Ballpark", bad)),
                "League abc"
            )
            .is_err());
        }
        assert!(check_graphics(
            &ini(GRAPHICS_FILE, &config.replace("True", "False")),
            "League abc"
        )
        .is_err());
    }
}
