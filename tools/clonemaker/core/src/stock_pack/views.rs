use super::{Appearance, Gpc, Painted, Texture};
use crate::{Error, Result, custom_textures};
use std::collections::BTreeMap;

const FAR: &str = "far_";

/// Parse the exact name used by Front Office. The two models number their textures independently.
pub fn template_key(name: &str) -> Option<(bool, usize)> {
    let base = name.strip_prefix(FAR).unwrap_or(name);
    let (i, w, h) = custom_textures::parse_name(base)?;
    (i < 256
        && (1..=1024).contains(&w)
        && (1..=1024).contains(&h)
        && base == format!("t{i:02}_{w}x{h}.png"))
    .then_some((base != name, i))
}

fn far_name(t: &Texture) -> String {
    format!("{FAR}{}", custom_textures::file_name(t))
}

type Files = BTreeMap<String, Vec<u8>>;

pub(super) struct Surface<'a> {
    pub key: String,
    template: &'a Texture,
    copy: Option<&'a Texture>,
}

impl<'a> Surface<'a> {
    pub fn near(t: &'a Texture) -> Self {
        Self {
            key: custom_textures::file_name(t),
            template: t,
            copy: None,
        }
    }

    fn far(t: &'a Texture, copy: Option<&'a Texture>) -> Self {
        Self {
            key: far_name(t),
            template: t,
            copy,
        }
    }

    pub fn source<'b>(&self, files: &'b Files) -> Option<(&'a Texture, &'b [u8])> {
        if let Some(bytes) = files.get(&self.key) {
            return Some((self.template, bytes));
        }
        let copy = self.copy?;
        files
            .get(&custom_textures::file_name(copy))
            .map(|png| (copy, png.as_slice()))
    }
}

// Track 1 packs different garment panels together. An edge can be on either sheet.
// Only use this table for guidance and validation. It never supplies pixels.
fn manual_targets(character: usize, near: usize) -> &'static [usize] {
    match (character, near) {
        (13 | 29..=32, 10) => &[7],
        (13 | 29..=32, 12 | 13 | 17) => &[8],
        (12 | 42, 7 | 11) => &[7],
        (12 | 42, 9 | 14 | 15) => &[8],
        (12 | 42, 10 | 17) => &[8, 7],
        (20 | 43, 7 | 11) => &[8],
        (20 | 43, 10 | 14 | 16) => &[9],
        (20 | 43, 9 | 18) => &[9, 8],
        (0, 2) => &[2],
        (1, 1) => &[1],
        (10, 4) => &[4],
        (11, 5) => &[5],
        _ => &[],
    }
}

pub(super) type Selection<'a> = BTreeMap<usize, Surface<'a>>;

pub(super) fn select<'a>(
    p: &Appearance,
    near: &'a Gpc,
    far: &'a Gpc,
) -> Result<(Selection<'a>, Selection<'a>)> {
    let mut close = Selection::new();
    let mut distant = Selection::new();
    let layers = [
        ("team replacement", &p.kit),
        ("player replacement", &p.individual),
        ("team overlay", &p.kit_overlay),
        ("player overlay", &p.player_overlay),
    ];
    for (_, files) in layers {
        for key in files.keys() {
            let invalid = || Error::new(format!("No template {key} for character {}", p.character));
            let (is_far, index) = template_key(key).ok_or_else(invalid)?;
            let (model, edits) = if is_far {
                (far, &mut distant)
            } else {
                (near, &mut close)
            };
            let t = model.textures.get(index).ok_or_else(invalid)?;
            let surface = if is_far {
                Surface::far(t, None)
            } else {
                Surface::near(t)
            };
            if surface.key != *key {
                return Err(invalid());
            }
            edits.insert(index, surface);
        }
    }
    if close.is_empty() {
        return Ok((close, distant));
    }
    let plan = Painted::plan(near, far)?;
    for (&index, surface) in &close {
        let mut found = false;
        for &(target, source, _) in &plan {
            if source == index {
                distant.insert(
                    target,
                    Surface::far(&far.textures[target], Some(surface.template)),
                );
                found = true;
            }
        }
        if found {
            continue;
        }
        let required: Vec<_> = manual_targets(p.character, index)
            .iter()
            .map(|&target| {
                far.textures.get(target).map(far_name).ok_or_else(|| {
                    Error::new("Check the distant model against a clean USA disc.".into())
                })
            })
            .collect::<Result<_>>()?;
        if required.is_empty() {
            return Err(Error::new(format!(
                "No verified distant texture for character {}, {}",
                p.character, surface.key
            )));
        }
        for (layer, files) in layers {
            if files.contains_key(&surface.key)
                && !required.iter().any(|name| files.contains_key(name))
            {
                return Err(Error::new(format!(
                    "{} needs {} in the {layer} for {}. Add the distant PNG from Export templates.",
                    surface.key,
                    required.join(" or "),
                    crate::constants::CHAR_NAMES[p.character]
                )));
            }
        }
    }
    Ok((close, distant))
}

/// Export both views privately. Keep template selection and installation on the same mapping.
pub fn templates(
    disc: &crate::disc::Disc,
    dol: &crate::binary::Dol,
    character: usize,
) -> Result<BTreeMap<String, Vec<u8>>> {
    let near = super::body(disc, dol, character)?;
    let far = Gpc::new(disc.load_subfile(dol, character * 19 + 1)?)?;
    let mut out = BTreeMap::new();
    let mut guide = format!(
        "{} artwork for Front Office\n\nKeep these disc templates private. Keep the file names.\nAdd matching files to the same layer. Use a transparent canvas for original overlays.\nUse only the files for the parts you edit. Review both views in practice.\nA far_ file overrides an automatic copy in its layer. Rio can share a texture between views. In that case both views must use the same pixels.\n\nClose-up to distant view\n",
        crate::constants::CHAR_NAMES[character]
    );
    let plan = Painted::plan(&near, &far)?;
    for t in &near.textures {
        let name = custom_textures::file_name(t);
        let copies: Vec<_> = plan
            .iter()
            .filter(|&&(_, source, _)| source == t.index)
            .map(|&(dest, _, _)| far_name(&far.textures[dest]))
            .collect();
        let targets: Vec<_> = manual_targets(character, t.index)
            .iter()
            .filter_map(|i| far.textures.get(*i))
            .map(far_name)
            .collect();
        let label = if !copies.is_empty() {
            format!("automatic copy to {}", copies.join(", "))
        } else if targets.is_empty() {
            "no verified pairing".into()
        } else {
            targets.join(" or ")
        };
        guide.push_str(&format!("{name} -> {label}\n"));
        out.insert(
            name,
            custom_textures::rgba_png(t.w, t.h, &custom_textures::decode(&near, t)?)?,
        );
    }
    for t in &far.textures {
        out.insert(
            far_name(t),
            custom_textures::rgba_png(t.w, t.h, &custom_textures::decode(&far, t)?)?,
        );
    }
    out.insert("README.txt".into(), guide.into_bytes());
    Ok(out)
}
