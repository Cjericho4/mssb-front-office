//! Inspect the saved Rio profile. NetPlay can replace the local code list at launch.
use super::install::{directory, metadata};
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, fs, path::Path};

pub(super) const CODE: &str = include_str!("league-player-textures.txt");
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

fn lines(text: &str) -> impl Iterator<Item = (&str, &str)> {
    let mut section = "";
    text.trim_start_matches('\u{feff}')
        .lines()
        .filter_map(move |raw| {
            let s = raw.trim();
            if let Some(name) = s.strip_prefix('[').and_then(|v| v.strip_suffix(']')) {
                section = name.trim();
                return None;
            }
            (!s.is_empty() && !s.starts_with(['#', ';'])).then_some((section, s))
        })
}

fn local_code(text: &str) -> Result<bool, String> {
    let selections = |key: &str| {
        lines(text)
            .filter(|(s, _)| s.eq_ignore_ascii_case(key))
            .filter_map(|(_, l)| l.strip_prefix('$').map(str::trim))
            .collect::<BTreeSet<_>>()
    };
    let enabled = selections("Gecko_Enabled");
    let disabled = selections("Gecko_Disabled");
    let mut active = false;
    let mut entries: Vec<Vec<String>> = Vec::new();
    for (_, l) in lines(text).filter(|(s, _)| s.eq_ignore_ascii_case("Gecko")) {
        if let Some(title) = l.strip_prefix('$') {
            let name = title.split('[').next().unwrap_or_default().trim();
            active = enabled.contains(name) && !disabled.contains(name);
            if active {
                entries.push(Vec::new());
            }
        } else if active && !l.starts_with('*') {
            entries.last_mut().unwrap().push(
                l.split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .to_ascii_uppercase(),
            );
        }
    }
    let mut found = false;
    for entry in entries {
        if entry
            .iter()
            .any(|s| s.starts_with("C20C0770") || s.starts_with("C2017814"))
        {
            if found || !entry.iter().map(String::as_str).eq(CODE.lines()) {
                return Err("Conflicting or modified texture code in GYQE01.ini. Disable the old or duplicate code in Rio. For a private rehearsal use only the supplied 65 lines.".into());
            }
            found = true;
        }
    }
    Ok(found)
}

fn check_graphics(text: &str, name: &str) -> Result<(), String> {
    let mut load = false;
    let mut packs = "";
    for (key, value) in lines(text)
        .filter(|(s, _)| s.eq_ignore_ascii_case("Settings"))
        .filter_map(|(_, l)| l.split_once('='))
    {
        let val = value.trim().trim_matches('"');
        if key.trim().eq_ignore_ascii_case("HiresTextures") {
            load = val.eq_ignore_ascii_case("true") || val == "1";
        } else if key
            .trim()
            .eq_ignore_ascii_case("TexturePacksActiveBaseball")
        {
            packs = val;
        }
    }
    if !load {
        return Err("Turn on Load Custom Textures in Rio and apply the change.".into());
    }
    let active: Vec<_> = packs.split('|').filter(|s| !s.is_empty()).collect();
    if active.first() != Some(&name) || active.iter().skip(1).any(|p| p.starts_with("League ")) {
        return Err(format!("In Rio’s baseball texture manager, put {name} first, deactivate other League packs and apply the change."));
    }
    Ok(())
}

pub(super) fn check_code(root: &Path) -> Result<bool, String> {
    local_code(&config(root, "GameSettings", "GYQE01.ini")?)
}

pub(super) fn graphics(root: &Path, name: &str) -> Result<(), String> {
    check_graphics(&config(root, "Config", "GFX.ini")?, name)
}

pub(crate) fn preflight(root: &Path, name: &str, rehearsal: bool) -> Result<(), String> {
    if rehearsal && !check_code(root)? {
        return Err("The saved Rio profile has no active League Desk texture code. For this private rehearsal enable the supplied 65 lines and save the settings on both machines.".into());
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
        let base=format!("[Gecko]\r\n$Local [League]\r\n*note\r\n{}$Old\nC2017814 0000001F\n[Gecko_Enabled]\n$Local\n",CODE.to_lowercase().replace('\n',"\r\n"));
        assert!(local_code(&base).unwrap());
        assert!(!local_code(&format!("{base}[Gecko_Disabled]\n$Local\n")).unwrap());
        assert!(local_code(&base.replace("00000040", "00000041")).is_err());
        assert!(local_code(&format!("{base}$Old")).is_err());
        assert!(local_code(&base.replace("c2017814", "c20c0770")).is_err());
        assert!(local_code(&format!("{base}[Gecko]\n$Local\n{CODE}")).is_err());
    }
    #[test]
    fn detect_stale_pack_order_and_disabled_loading() {
        let config =
            "[Settings]\nHiresTextures = True\nTexturePacksActiveBaseball = League abc|Ballpark\n";
        assert!(check_graphics(config, "League abc").is_ok());
        for bad in [
            "League other",
            "League abc|League other",
            "Old|League abc",
            "League abc|League abc",
        ] {
            assert!(
                check_graphics(&config.replace("League abc|Ballpark", bad), "League abc").is_err()
            );
        }
        assert!(check_graphics(&config.replace("True", "False"), "League abc").is_err());
    }
}
