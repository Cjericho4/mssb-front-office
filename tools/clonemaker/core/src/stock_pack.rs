//! Project Rio 2.3.0 body replacements for the roster-slot tag hook.
mod views;
use crate::{
    Error, Result,
    binary::Dol,
    custom_textures::{self, Painted},
    disc::Disc,
    texture::{Gpc, Texture},
};
use std::collections::{BTreeMap, BTreeSet};
use views::Surface;
pub use views::{template_key, templates};
use xxhash_rust::xxh64::xxh64;

/// Resolved art for a single roster slot. Empty maps select retail art.
#[derive(Default)]
pub struct Appearance {
    /// Native USA character ID.
    pub character: usize,
    /// 0x10 + 9 * controller team + batting slot. Independent of the pixel encoding.
    pub tag: u8,
    /// Team PNGs keyed by the exported template name for each view.
    pub kit: BTreeMap<String, Vec<u8>>,
    /// Player PNGs override the corresponding kit entries.
    pub individual: BTreeMap<String, Vec<u8>>,
    /// Club RGBA overlays applied after both replacements, clipped to the selected base alpha.
    pub kit_overlay: BTreeMap<String, Vec<u8>>,
    /// Player RGBA overlays applied last. Both overlays must visibly affect each view.
    pub player_overlay: BTreeMap<String, Vec<u8>>,
}

/// Number of texture assignments before identical filenames are combined.
#[derive(serde::Serialize, Debug)]
pub struct Coverage {
    /// Slot tag.
    pub tag: u8,
    /// Native character ID.
    pub character: usize,
    /// Painted near assignments.
    pub near: usize,
    /// Painted distant assignments.
    pub far: usize,
    /// Unpainted near assignments restored from the clean disc.
    pub fallback_near: usize,
    /// Unpainted distant assignments restored from the clean disc.
    pub fallback_far: usize,
    /// Compare visible pixels within one character ID, ignoring exact copies at larger scales.
    pub look_id: String,
}

/// Validated output in deterministic filename order.
#[derive(Default)]
pub struct Pack {
    /// Rio basename to replacement PNG.
    pub files: BTreeMap<String, Vec<u8>>,
    /// Assignment counts in input order.
    pub coverage: Vec<Coverage>,
}

/// Load the near templates from a preflighted USA disc.
pub fn body(disc: &Disc, dol: &Dol, character: usize) -> Result<Gpc> {
    if character >= crate::constants::CHAR_NAMES.len() {
        return Err(Error::new(format!("Invalid character ID {character}")));
    }
    Gpc::new(disc.effective_body(dol, character)?)
}

const ROW_MARKS: [u32; 18] = [
    0x0000_0040,
    0x0000_0041,
    0x0000_0061,
    0x0001_0000,
    0x0001_0001,
    0x0001_0041,
    0x0001_0061,
    0x0020_0021,
    0x0021_0001,
    0x0021_0021,
    0x0021_0060,
    0x0040_0021,
    0x0040_0061,
    0x0041_0021,
    0x0041_0060,
    0x0060_0001,
    0x0060_0061,
    0x0061_0021,
];

#[derive(Clone, Copy)]
enum Mark {
    None,
    Byte(u8),
    LowBits(usize),
}

impl Mark {
    fn apply(self, pixels: &mut [u8], fmt: u8) -> Result<()> {
        let tile = pixels
            .get_mut(..32)
            .ok_or_else(|| Error::new("Truncated tagged texture".into()))?;
        match self {
            Mark::None => {}
            Mark::Byte(value) => tile[7] = value,
            // Rio samples the first eight bytes before full replacement lookup.
            Mark::LowBits(row) if fmt == 14 => {
                let word = u32::from_be_bytes(tile[..4].try_into().unwrap());
                let red = if word >> 16 > word & 0xffff {
                    0x0800_0000
                } else {
                    0x0000_0800
                };
                let marked = (word & !0x0861_0861) | red | ROW_MARKS[row];
                tile[..4].copy_from_slice(&marked.to_be_bytes());
            }
            Mark::LowBits(row) if fmt == 8 => {
                for (i, byte) in tile[..8].iter_mut().enumerate() {
                    *byte = (*byte & !1) | (((row as u8 + 0x10) >> (7 - i)) & 1);
                }
            }
            Mark::LowBits(_) => {
                return Err(Error::new("Unsupported low-bit texture format".into()));
            }
        }
        Ok(())
    }
}

fn name(g: &Gpc, t: &Texture, tag: u8) -> Result<String> {
    marked_name(g, t, Mark::Byte(tag))
}

fn marked_name(g: &Gpc, t: &Texture, mark: Mark) -> Result<String> {
    let mut data = t.bytes(&g.data)?;
    let (pixels, palette) = data.split_at_mut(t.size);
    mark.apply(pixels, t.fmt)?;
    let palette_name = match (t.fmt, t.colours) {
        (14, 0) if t.w.is_multiple_of(8) && t.h.is_multiple_of(8) => String::new(),
        (8, 16) | (9, 256) => {
            // Rio hashes only the inclusive palette span referenced after tagging.
            let (mut low, mut high) = (255u8, 0u8);
            for &byte in pixels.iter() {
                let (a, b) = if t.fmt == 8 {
                    (byte >> 4, byte & 15)
                } else {
                    (byte, byte)
                };
                low = low.min(a).min(b);
                high = high.max(a).max(b);
            }
            format!(
                "_{:016x}",
                xxh64(&palette[2 * low as usize..2 * (high as usize + 1)], 0)
            )
        }
        _ => {
            return Err(Error::new(format!(
                "Unsupported texture format {} with {} palette entries",
                t.fmt, t.colours
            )));
        }
    };
    let mip = match g.data[t.hdr + 14] {
        0 | 1 => "",
        2..=5 => "_m",
        _ => return Err(Error::new("Invalid GX minification filter".into())),
    };
    Ok(format!(
        "tex1_{}x{}{mip}_{:016x}{palette_name}_{}.png",
        t.w,
        t.h,
        xxh64(pixels, 0),
        t.fmt
    ))
}

fn validate(t: &Texture, key: &str, png: &[u8]) -> Result<Vec<u8>> {
    let info = png::Decoder::new(std::io::Cursor::new(png))
        .read_info()
        .map_err(|_| Error::new(format!("Invalid PNG {key}")))?;
    let (w, h) = info.info().size();
    if ![1, 2, 4, 8, 16]
        .into_iter()
        .any(|s| (w as usize, h as usize) == (s * t.w, s * t.h))
        || info.info().animation_control.is_some()
    {
        return Err(Error::new(format!(
            "{key} needs a static PNG at 1, 2, 4, 8 or 16 times the template dimensions"
        )));
    }
    Ok(custom_textures::decode_png(png, key)?.2)
}

fn insert(pack: &mut Pack, key: String, png: &[u8]) -> Result<()> {
    if let Some(previous) = pack.files.get(&key) {
        if previous != png
            && custom_textures::decode_png(previous, &key)?
                != custom_textures::decode_png(png, &key)?
        {
            return Err(Error::new(format!(
                "Conflicting artwork for shared Rio texture {key}"
            )));
        }
    } else {
        pack.files.insert(key, png.to_vec());
    }
    Ok(())
}

// GX CMPR uses a 5:3 blend and stores the midpoint RGB even under zero alpha.
// Studio previews use the DXT1 convention instead.
fn clean_pixels(g: &Gpc, t: &Texture) -> Result<Vec<u8>> {
    let data = t.bytes(&g.data)?;
    if t.fmt != 14 {
        let mut pixels = crate::texture_encode::decode_texture_rgba(&data, t)?;
        if t.tlut_fmt == 2 {
            for px in pixels.as_chunks_mut::<4>().0 {
                let a = px[3] >> 5;
                px[3] = (a << 5) | (a << 2) | (a >> 1);
            }
        }
        return Ok(pixels);
    }
    let mut out = vec![0; t.w * t.h * 4];
    for (block, b) in data.as_chunks::<8>().0.iter().enumerate() {
        let a = u16::from_be_bytes([b[0], b[1]]);
        let c = u16::from_be_bytes([b[2], b[3]]);
        let first = crate::texture::rgb565(a);
        let second = crate::texture::rgb565(c);
        let blend = |weight: u16| -> [u8; 3] {
            std::array::from_fn(|i| {
                ((weight * first[i] as u16 + (8 - weight) * second[i] as u16) >> 3) as u8
            })
        };
        let colors = [
            first,
            second,
            blend(if a > c { 5 } else { 4 }),
            blend(if a > c { 3 } else { 4 }),
        ];
        let x = block / 4 % (t.w / 8) * 8 + block % 2 * 4;
        let y = block / 4 / (t.w / 8) * 8 + (block / 2) % 2 * 4;
        for row in 0..4 {
            for col in 0..4 {
                let k = ((b[4 + row] >> (6 - 2 * col)) & 3) as usize;
                let offset = 4 * ((y + row) * t.w + x + col);
                out[offset..offset + 3].copy_from_slice(&colors[k]);
                out[offset + 3] = if k == 3 && a <= c { 0 } else { 255 };
            }
        }
    }
    Ok(out)
}

struct Layer {
    width: usize,
    pixels: Vec<u8>,
}

impl Layer {
    fn from_png(template: &Texture, key: &str, png: &[u8]) -> Result<Self> {
        let pixels = validate(template, key, png)?;
        let width = u32::from_be_bytes(png[16..20].try_into().unwrap()) as usize;
        Ok(Self { width, pixels })
    }

    fn sample(&self, x: usize, y: usize, width: usize) -> [u8; 4] {
        let scale = width / self.width;
        self.pixels.as_chunks::<4>().0[(y / scale) * self.width + x / scale]
    }
}

// Straight RGBA8, clipped to the base alpha. Round once per layer.
fn paint(base: [u8; 4], ink: [u8; 4]) -> [u8; 4] {
    if base[3] == 0 {
        return base;
    }
    let a = u16::from(ink[3]);
    let mut out = base;
    for i in 0..3 {
        out[i] = ((u16::from(ink[i]) * a + u16::from(base[i]) * (255 - a) + 127) / 255) as u8;
    }
    out
}

// An exact nearest-neighbor copy can change color only on source pixel boundaries.
// The greatest common divisor of all such boundaries is the largest uniform scale.
fn visible_digest(width: usize, mut rgba: Vec<u8>) -> u64 {
    fn gcd(mut a: usize, mut b: usize) -> usize {
        while b != 0 {
            (a, b) = (b, a % b);
        }
        a
    }
    let pixels = rgba.as_chunks_mut::<4>().0;
    let height = pixels.len() / width;
    let mut scale = gcd(width, height);
    for i in 0..pixels.len() {
        if pixels[i][3] == 0 {
            pixels[i] = [0; 4];
        }
        if scale == 1 {
            continue;
        }
        let x = i % width;
        if x != 0 && pixels[i] != pixels[i - 1] {
            scale = gcd(scale, x);
        }
        if i >= width && pixels[i] != pixels[i - width] {
            scale = gcd(scale, i / width);
        }
    }
    let w = width / scale;
    let h = height / scale;
    if scale > 1 {
        for y in 0..h {
            for x in 0..w {
                pixels[y * w + x] = pixels[(y * width + x) * scale];
            }
        }
    }
    xxh64(&rgba[..4 * w * h], w as u64)
}

fn resolve(
    p: &Appearance,
    surface: &Surface<'_>,
    model: &Gpc,
    t: &Texture,
) -> Result<(Vec<u8>, u64)> {
    let key = surface.key.as_str();
    let personal = surface.source(&p.individual);
    let team = surface.source(&p.kit);
    if personal.is_some()
        && let Some((template, png)) = team
    {
        validate(template, key, png)?;
    }
    let layer = |map: &BTreeMap<String, Vec<u8>>| {
        surface
            .source(map)
            .map(|(template, png)| Layer::from_png(template, key, png))
            .transpose()
    };
    let club = layer(&p.kit_overlay)?;
    let player = layer(&p.player_overlay)?;
    let base = if let Some((template, png)) = personal.or(team) {
        let image = Layer::from_png(template, key, png)?;
        if club.is_none() && player.is_none() {
            return Ok((png.to_vec(), visible_digest(image.width, image.pixels)));
        }
        image
    } else {
        Layer {
            width: t.w,
            pixels: clean_pixels(model, t)?,
        }
    };
    let width = club
        .iter()
        .chain(&player)
        .map(|l| l.width)
        .fold(base.width, usize::max);
    if !width.is_multiple_of(base.width)
        || club
            .iter()
            .chain(&player)
            .any(|l| !width.is_multiple_of(l.width))
    {
        return Err(Error::new(format!(
            "The distant model does not scale evenly for {key}"
        )));
    }
    let height = width / t.w * t.h;
    let mut result = Vec::with_capacity(width * height * 4);
    let mut club_visible = club.is_none();
    let mut player_visible = player.is_none();
    for y in 0..height {
        for x in 0..width {
            let original = base.sample(x, y, width);
            let team = club
                .as_ref()
                .map_or(original, |l| paint(original, l.sample(x, y, width)));
            let mark = player.as_ref().map_or([0; 4], |l| l.sample(x, y, width));
            let final_pixel = paint(team, mark);
            club_visible |= final_pixel != paint(original, mark);
            player_visible |= final_pixel != team;
            result.extend_from_slice(&final_pixel);
        }
    }
    if !club_visible || !player_visible {
        let which = if !club_visible { "Team" } else { "Player" };
        return Err(Error::new(format!(
            "{which} overlay on {key} has no visible effect at {}x{} for tag {:#x}. Check opacity, overlap and the base silhouette.",
            t.w, t.h, p.tag
        )));
    }
    Ok((
        custom_textures::rgba_png(width, height, &result)?,
        visible_digest(width, result),
    ))
}

/// Build replacements without writing a disc or a pack directory.
/// Callers validate the disc and resolve team, player and side selections first.
/// Keep the exported names for all static PNGs. Use 1, 2, 4, 8 or 16 times their dimensions.
/// Overlays use integer nearest-neighbor expansion to the largest selected layer.
/// Blend RGB in byte space and keep the original base alpha, including partial transparency.
/// CI names match only the disc palette. Runtime palette changes can miss them.
pub fn build(disc: &Disc, dol: &Dol, players: &[Appearance]) -> Result<Pack> {
    build_range(disc, dol, players, 0x10)
}

/// Build for VicklessFalcon's C20C0770 hook. Supply all 18 active rows.
/// Appearance tags identify controller-team and batting row even if input order varies.
/// They remain local record keys. The hook instead adds an occurrence offset to each
/// texture's original byte. Validate the whole pack before writing any files.
pub fn build_duplicate_textures(disc: &Disc, dol: &Dol, players: &[Appearance]) -> Result<Pack> {
    let offsets = occurrence_offsets(players)?;
    build_marked(disc, dol, players, 0x10, Scheme::Occurrence(&offsets))
}

/// Build for the experimental low-bit hook. Resolve all 18 active rows first.
pub fn build_low_bits(disc: &Disc, dol: &Dol, players: &[Appearance]) -> Result<Pack> {
    if players.len() != 18 {
        return Err(Error::new(
            "Low-bit textures require all 18 roster rows".into(),
        ));
    }
    build_marked(disc, dol, players, 0x10, Scheme::LowBits)
}

/// One look for a roster file: only the painted textures of one character, under the names Rio
/// computes for the untouched disc. A client that knows the lineup can match them to a marked slot.
/// The PNGs can contain retail pixels below an overlay, so they stay private like every other pack.
pub fn build_look(disc: &Disc, dol: &Dol, look: &Appearance) -> Result<BTreeMap<String, Vec<u8>>> {
    let near = body(disc, dol, look.character)?;
    let far = Gpc::new(disc.load_subfile(dol, look.character * 19 + 1)?)?;
    let (selected, distant) = views::select(look, &near, &far)?;
    let mut pack = Pack::default();
    let models = [(&near, &selected), (&far, &distant)];
    for (model, edits) in models {
        for t in &model.textures {
            if let Some(surface) = edits.get(&t.index) {
                let key = marked_name(model, t, Mark::None)?;
                insert(&mut pack, key, &resolve(look, surface, model, t)?.0)?;
            }
        }
    }
    // An unpainted texture with the same pixels has the same name, so it would change too.
    for (model, edits) in models {
        for t in &model.textures {
            let key = marked_name(model, t, Mark::None)?;
            if !edits.contains_key(&t.index) && pack.files.contains_key(&key) {
                let original = custom_textures::rgba_png(t.w, t.h, &clean_pixels(model, t)?)?;
                insert(&mut pack, key, &original)?;
            }
        }
    }
    Ok(pack.files)
}

#[derive(Clone, Copy)]
enum Scheme<'a> {
    Slot,
    Occurrence(&'a [u8; 18]),
    LowBits,
}

fn occurrence_offsets(players: &[Appearance]) -> Result<[u8; 18]> {
    let mut rows = [None; 18];
    for player in players {
        let Some(row) = player
            .tag
            .checked_sub(0x10)
            .and_then(|i| rows.get_mut(i as usize))
        else {
            return Err(Error::new("Expected a row tag from 0x10 to 0x21".into()));
        };
        if row.replace(player.character).is_some() {
            return Err(Error::new(format!("Repeated roster tag {:#x}", player.tag)));
        }
    }
    let mut offsets = [0; 18];
    for (i, slot) in rows.iter().enumerate() {
        if slot.is_none() {
            return Err(Error::new(
                "Duplicate textures require all 18 roster rows".into(),
            ));
        }
        let start = i / 9 * 9;
        let prior = rows[start..i].iter().filter(|c| *c == slot).count();
        if prior != 0 || rows[..start].contains(slot) {
            offsets[i] = (start + prior) as u8;
        }
    }
    Ok(offsets)
}

fn occurrence_byte(model: &Gpc, t: &Texture, delta: u8) -> Result<u8> {
    // Each descriptor performs a store, including aliases of the same pixel buffer.
    let count = model
        .textures
        .iter()
        .filter(|other| other.data == t.data)
        .count();
    let original = model
        .data
        .get(t.data..)
        .and_then(|p| p.get(7))
        .ok_or_else(|| Error::new("Truncated duplicate texture".into()))?;
    Ok(original.wrapping_add(delta.wrapping_mul(count as u8)))
}

fn build_range(disc: &Disc, dol: &Dol, players: &[Appearance], base: u8) -> Result<Pack> {
    build_marked(disc, dol, players, base, Scheme::Slot)
}

fn build_marked(
    disc: &Disc,
    dol: &Dol,
    players: &[Appearance],
    base: u8,
    scheme: Scheme<'_>,
) -> Result<Pack> {
    let mut owners = BTreeMap::new();
    let mut pack = Pack::default();
    let mut tags = BTreeSet::new();
    for p in players {
        let Appearance { character, tag, .. } = *p;
        if !(base..=base + 17).contains(&tag) || !tags.insert(tag) {
            return Err(Error::new(format!(
                "Invalid or repeated roster tag {tag:#x}"
            )));
        }
        let near = body(disc, dol, character)?;
        let far = Gpc::new(disc.load_subfile(dol, character * 19 + 1)?)?;
        if matches!(scheme, Scheme::LowBits) {
            for g in [&near, &far] {
                if g.texture != 32
                    || !(1..=35).contains(&g.textures.len())
                    || g.textures.iter().any(|t| t.data < 64 || t.data % 32 != 0)
                {
                    return Err(Error::new(format!(
                        "Unexpected model layout for character {character}"
                    )));
                }
            }
        }
        let (selected, distant) = views::select(p, &near, &far)?;
        let mut look = xxhash_rust::xxh64::Xxh64::new(0);
        for (model, edits) in [(&near, &selected), (&far, &distant)] {
            for t in &model.textures {
                let row = (tag - base) as usize;
                let key = match scheme {
                    Scheme::Slot => name(model, t, tag)?,
                    Scheme::Occurrence(deltas) => {
                        name(model, t, occurrence_byte(model, t, deltas[row])?)?
                    }
                    Scheme::LowBits => marked_name(model, t, Mark::LowBits(row))?,
                };
                let (png, digest) = if let Some(surface) = edits.get(&t.index) {
                    resolve(p, surface, model, t)?
                } else {
                    let rgba = clean_pixels(model, t)?;
                    (
                        custom_textures::rgba_png(t.w, t.h, &rgba)?,
                        visible_digest(t.w, rgba),
                    )
                };
                if !matches!(scheme, Scheme::Slot) {
                    let owner = (character, tag, t.index);
                    let first = *owners.entry(key.clone()).or_insert(owner);
                    let describe = |(id, row, tex): (usize, u8, usize)| {
                        format!(
                            "{} on P{} row {} texture {}",
                            crate::constants::CHAR_NAMES[id],
                            (row - base) / 9 + 1,
                            (row - base) % 9,
                            tex
                        )
                    };
                    insert(&mut pack, key, &png).map_err(|e| {
                        Error::new(format!("{e} ({} and {})", describe(first), describe(owner)))
                    })?;
                } else {
                    insert(&mut pack, key, &png)?;
                }
                look.update(&digest.to_be_bytes());
            }
        }
        pack.coverage.push(Coverage {
            character,
            tag,
            near: selected.len(),
            far: distant.len(),
            fallback_near: near.textures.len() - selected.len(),
            fallback_far: far.textures.len() - distant.len(),
            look_id: format!("{:016x}", look.digest()),
        });
    }
    Ok(pack)
}
#[cfg(test)]
mod look_tests;
#[cfg(test)]
mod uniform_tests;
#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, path::Path};

    pub(super) fn pngs(dir: &Path) -> BTreeMap<String, Vec<u8>> {
        fs::read_dir(dir)
            .unwrap()
            .map(|x| x.unwrap().path())
            .filter(|p| p.extension().is_some_and(|e| e == "png"))
            .map(|p| {
                (
                    p.file_name().unwrap().to_str().unwrap().to_owned(),
                    fs::read(p).unwrap(),
                )
            })
            .collect()
    }

    #[test]
    #[ignore = "requires local retail extraction and Christmas fixtures"]
    fn christmas() {
        let d = Disc::folder(std::env::var("USA_DISC").unwrap()).unwrap();
        let dol = Dol::new(d.system("main.dol").unwrap()).unwrap();
        let root = std::path::PathBuf::from(std::env::var("XMAS_KIT").unwrap());
        let mut players = vec![];
        let mut expected = BTreeMap::new();
        for (i, (character, folder)) in [
            (2, "1_dk_a"),
            (3, "2_diddy"),
            (2, "3_dk_b"),
            (39, "4_dixie"),
            (2, "5_dk_c"),
            (1, "6_luigi"),
            (40, "7_goomba"),
            (5, "8_daisy"),
            (6, "9_yoshi"),
        ]
        .into_iter()
        .enumerate()
        {
            players.push(Appearance {
                character,
                tag: 0xa0 + i as u8,
                individual: pngs(&root.join("art").join(folder)),
                ..Default::default()
            });
            expected.extend(pngs(
                &root.join("dist/TexturePacks/Christmas League").join(folder),
            ));
        }
        let shared = players[0].individual.keys().next().unwrap().clone();
        let alternate = players[2].individual[&shared].clone();
        players[0].kit.insert(shared, alternate);
        players[1].kit = std::mem::take(&mut players[1].individual);
        assert!(build(&d, &dol, &players).is_err());
        let result = build_range(&d, &dol, &players, 0xa0).unwrap();
        assert_eq!(
            result
                .coverage
                .iter()
                .map(|c| c.near + c.far)
                .sum::<usize>(),
            70
        );
        assert_eq!(expected.len(), 38);
        for (key, png) in expected {
            assert!(
                custom_textures::decode_png(&result.files[&key], &key).unwrap()
                    == custom_textures::decode_png(&png, &key).unwrap(),
                "{key}"
            );
        }
        for p in &mut players {
            p.tag -= 0x90;
        }
        for (i, character) in [2, 2, 0, 4, 12, 15, 29, 37, 40].into_iter().enumerate() {
            players.push(Appearance {
                character,
                tag: 0x19 + i as u8,
                ..Default::default()
            });
        }
        let start = std::time::Instant::now();
        let pack = build(&d, &dol, &players).unwrap();
        eprintln!(
            "18 slots: {} PNGs, {} bytes, {:?}",
            pack.files.len(),
            pack.files.values().map(Vec::len).sum::<usize>(),
            start.elapsed()
        );
        assert_eq!(pack.coverage[9].look_id, pack.coverage[10].look_id);
        assert_ne!(pack.coverage[0].look_id, pack.coverage[2].look_id);
        assert_ne!(pack.coverage[0].look_id, pack.coverage[9].look_id);
        for c in &pack.coverage {
            assert!(c.fallback_near > 0 && c.fallback_far > 0);
        }
    }
    #[test]
    fn low_bits_preserve_cmpr_order_and_repeated_writes() {
        let mut keys = BTreeSet::new();
        for (row, bits) in ROW_MARKS.into_iter().enumerate() {
            assert!(keys.insert(bits));
            assert_eq!(bits & !0x0061_0061, 0);
            for (a, b) in [
                (0u16, 0u16),
                (1, 0),
                (0xc17, 0xc16),
                (0, 1),
                (0xffff, 0xffff),
            ] {
                let mut tile = [a.to_be_bytes(), b.to_be_bytes(), [0; 2], [0; 2]]
                    .concat()
                    .repeat(4);
                let mark = Mark::LowBits(row);
                mark.apply(&mut tile, 14).unwrap();
                for block in tile.chunks_exact(8) {
                    assert_eq!(block[..2] > block[2..4], a > b);
                }
                let once = tile.clone();
                mark.apply(&mut tile, 14).unwrap();
                assert_eq!(tile, once);
            }
        }
    }

    #[test]
    #[ignore = "requires the private US ISO"]
    fn low_bits_retail_audit() {
        let disc = Disc::iso(std::env::var("USA_ISO").unwrap()).unwrap();
        let dol = Dol::new(disc.system("main.dol").unwrap()).unwrap();
        fn first_sample(bytes: &[u8]) -> (u32, u32) {
            // ARM CRC32 and x86 CRC32C. All later samples are identical for one source.
            let fold = |poly: u32| {
                let mut crc = 0u32;
                for &byte in &bytes[..8] {
                    crc ^= u32::from(byte);
                    for _ in 0..8 {
                        crc = (crc >> 1) ^ if crc & 1 == 1 { poly } else { 0 };
                    }
                }
                crc
            };
            (fold(0xedb8_8320), fold(0x82f6_3b78))
        }
        let mut originals = BTreeSet::new();
        let mut owner = BTreeMap::new();
        let mut counts = [0; 2];
        let mut worst = [[0u8; 2]; 3];
        let mut alpha = [BTreeSet::new(), BTreeSet::new(), BTreeSet::new()];
        for c in 0..crate::constants::CHAR_NAMES.len() {
            let near = body(&disc, &dol, c).unwrap();
            let far = Gpc::new(disc.load_subfile(&dol, c * 19 + 1).unwrap()).unwrap();
            for model in [&near, &far] {
                assert_eq!(&model.data[..4], &[0, 0, 0, 32]);
                assert!((1..=35).contains(&model.textures.len()));
                for t in &model.textures {
                    assert_eq!(t.data % 32, 0);
                    assert!(t.data >= 64 && t.size >= 32);
                    let indexed = usize::from(t.fmt == 8);
                    counts[indexed] += 1;
                    let orig = model.data[t.data + 7];
                    let stock = name(model, t, orig).unwrap();
                    originals.insert(stock.clone());
                    let mut tile = t.clone();
                    tile.w = 8;
                    tile.h = 8;
                    tile.size = 32;
                    let pristine = clean_pixels(model, &tile).unwrap();
                    let mut sample = Gpc::new(model.data.clone()).unwrap();
                    let tag_region = t.data..t.data + 32;
                    let mut prefixes = BTreeSet::new();
                    assert!(prefixes.insert(model.data[t.data..t.data + 8].to_vec()));
                    let (arm, x86) = first_sample(&model.data[tag_region.clone()]);
                    let mut arm_samples = BTreeSet::from([arm]);
                    let mut x86_samples = BTreeSet::from([x86]);
                    for row in 0..18 {
                        let candidate = Mark::LowBits(row);
                        let filename = marked_name(model, t, candidate).unwrap();
                        let expected = (stock.clone(), row);
                        if let Some(previous) = owner.insert(filename, expected.clone()) {
                            assert_eq!(previous, expected);
                        }
                        let schemes = [
                            Mark::Byte(occurrence_byte(model, t, row as u8).unwrap()),
                            Mark::Byte(0x10 + row as u8),
                            candidate,
                        ];
                        for (scheme, mark) in schemes.into_iter().enumerate() {
                            let buf = &mut sample.data[tag_region.clone()];
                            buf.copy_from_slice(&model.data[tag_region.clone()]);
                            mark.apply(buf, t.fmt).unwrap();
                            if scheme == 2 {
                                assert!(prefixes.insert(buf[..8].to_vec()), "{stock} row {row}");
                                let (arm, x86) = first_sample(buf);
                                assert!(arm_samples.insert(arm), "ARM cache {stock} row {row}");
                                assert!(x86_samples.insert(x86), "x86 cache {stock} row {row}");
                                assert_eq!(buf[8..], model.data[t.data + 8..t.data + 32]);
                                let first = buf.to_vec();
                                mark.apply(buf, t.fmt).unwrap();
                                assert_eq!(buf, first);
                            }
                            let pixels = clean_pixels(&sample, &tile).unwrap();
                            for (j, (&before, after)) in pristine.iter().zip(pixels).enumerate() {
                                if j % 4 == 3 {
                                    if before != after {
                                        alpha[scheme].insert(stock.clone());
                                    }
                                } else {
                                    worst[scheme][indexed] =
                                        worst[scheme][indexed].max(before.abs_diff(after));
                                }
                            }
                        }
                    }
                }
            }
        }
        assert_eq!(counts, [1578, 12]);
        assert_eq!(owner.len(), originals.len() * 18);
        assert!(originals.iter().all(|key| !owner.contains_key(key)));
        eprintln!(
            "stock={} output={} max_rgb={worst:?} alpha={:?}",
            originals.len(),
            owner.len(),
            alpha.each_ref().map(BTreeSet::len)
        );
        assert!(alpha[2].is_empty());
        assert!(worst[2][0] <= 12 && worst[2][1] <= 17);
    }

    fn duplicate_game() -> Vec<Appearance> {
        [2, 3, 39, 2, 2, 1, 40, 5, 6, 0, 4, 5, 2, 7, 8, 2, 9, 10]
            .into_iter()
            .enumerate()
            .map(|(i, character)| Appearance {
                tag: 0x10 + i as u8,
                character,
                ..Default::default()
            })
            .collect()
    }

    #[test]
    fn duplicate_offsets_follow_controller_and_row() {
        let mut game = duplicate_game();
        let expected = [0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0, 9, 9, 0, 0, 10, 0, 0];
        assert_eq!(occurrence_offsets(&game).unwrap(), expected);
        game.reverse();
        assert_eq!(occurrence_offsets(&game).unwrap(), expected);
        game.reverse();
        game[9].character = 11;
        game[11].character = 11;
        let second_only = occurrence_offsets(&game).unwrap();
        assert_eq!((second_only[9], second_only[11]), (0, 10));
        game[0].character = 7;
        let traded = occurrence_offsets(&game).unwrap();
        assert_eq!((traded[3], traded[4], traded[13]), (0, 1, 9));
        for p in &mut game {
            p.character = 2;
        }
        assert_eq!(
            occurrence_offsets(&game).unwrap(),
            std::array::from_fn(|i| i as u8)
        );
    }

    #[test]
    fn duplicate_offsets_require_a_bijection() {
        let mut game = duplicate_game();
        assert!(occurrence_offsets(&game[1..]).is_err());
        for invalid in [0x0f, 0x11, 0x22] {
            game[0].tag = invalid;
            assert!(occurrence_offsets(&game).is_err());
        }
    }

    #[test]
    fn duplicate_offsets_add_once_per_descriptor_and_wrap() {
        let mut model = fixture(14, 0);
        model.data[67] = 255;
        let tex = model.textures[0].clone();
        assert_eq!(occurrence_byte(&model, &tex, 0).unwrap(), 255);
        assert_eq!(occurrence_byte(&model, &tex, 1).unwrap(), 0);
        model.textures.push(tex.clone());
        assert_eq!(occurrence_byte(&model, &tex, 2).unwrap(), 3);
        assert_eq!(model.data[67], 255);
    }

    #[test]
    #[ignore = "requires a private US ISO and Christmas source images"]
    fn duplicate_christmas() {
        let d = Disc::iso(std::env::var("USA_ISO").unwrap()).unwrap();
        let dol = Dol::new(d.system("main.dol").unwrap()).unwrap();
        let root = std::path::PathBuf::from(std::env::var("XMAS_KIT").unwrap()).join("art");
        let mut game = duplicate_game();
        for (i, player) in [(0, "1_dk_a"), (3, "3_dk_b"), (4, "5_dk_c")] {
            game[i].individual = pngs(&root.join(player));
        }
        let pack = build_duplicate_textures(&d, &dol, &game).unwrap();
        assert_eq!(pack.coverage.len(), 18);
        for hash in [
            "a846845dd75cd952",
            "2f66c0c0c6cc30a7",
            "9516e2e29d3352de",
            "d072241caa074b8b",
            "ba7d4b926e0bb7af",
        ] {
            assert!(
                pack.files
                    .contains_key(&format!("tex1_128x128_{hash}_14.png"))
            );
        }
        game[1].individual = pngs(&root.join("2_diddy"));
        game[2].individual = pngs(&root.join("4_dixie"));
        let err = build_duplicate_textures(&d, &dol, &game)
            .err()
            .unwrap()
            .to_string();
        assert!(err.contains("fdc3869c86b88a89"), "{err}");
        game[1].individual.clear();
        game[2].individual.clear();
        game[5].individual = pngs(&root.join("6_luigi"));
        let err = build_duplicate_textures(&d, &dol, &game)
            .err()
            .unwrap()
            .to_string();
        assert!(err.contains("999cce2b9c694d82"), "{err}");
        for (i, player) in [
            (1, "2_diddy"),
            (2, "4_dixie"),
            (6, "7_goomba"),
            (7, "8_daisy"),
            (8, "9_yoshi"),
        ] {
            game[i].individual = pngs(&root.join(player));
        }
        let legacy = build(&d, &dol, &game).unwrap();
        let candidate = build_low_bits(&d, &dol, &game).unwrap();
        for pack in [&legacy, &candidate] {
            assert_eq!(pack.coverage.len(), 18);
            assert_eq!(
                pack.coverage.iter().map(|c| c.near + c.far).sum::<usize>(),
                70
            );
        }
        assert!(build_low_bits(&d, &dol, &game[..17]).is_err());
        let model = body(&d, &dol, 2).unwrap();
        let key = |i| marked_name(&model, &model.textures[8], Mark::LowBits(i)).unwrap();
        let order = [4, 3, 0, 1, 2, 5, 6, 7, 8];
        for (new_row, old_row) in order.into_iter().enumerate() {
            game[old_row].tag = 0x10 + new_row as u8;
        }
        let away = build_low_bits(&d, &dol, &game).unwrap();
        for (new_row, old_row) in [4, 3, 0].into_iter().enumerate() {
            assert_eq!(away.files[&key(new_row)], candidate.files[&key(old_row)]);
        }
        for (i, p) in game.iter_mut().enumerate() {
            p.tag = 0x10 + i as u8;
        }
        let mut moved = std::mem::take(&mut game[3].individual);
        std::mem::swap(&mut moved, &mut game[4].individual);
        game[3].individual = moved;
        let swap = build_low_bits(&d, &dol, &game).unwrap();
        assert_ne!(candidate.files[&key(3)], candidate.files[&key(4)]);
        assert_eq!(candidate.files[&key(3)], swap.files[&key(4)]);
        assert_eq!(candidate.files[&key(4)], swap.files[&key(3)]);
        assert_eq!(candidate.files[&key(0)], swap.files[&key(0)]);
    }

    fn fixture(fmt: u8, colours: usize) -> Gpc {
        let mut data = vec![0; 128 + 2 * colours];
        data[0..4].copy_from_slice(&16u32.to_be_bytes());
        let end = data.len() as u32;
        data[4..8].copy_from_slice(&end.to_be_bytes());
        data[17] = 1;
        data[23] = 44;
        data[27] = 112;
        data[29] = 8;
        data[31] = 8;
        data[43] = fmt;
        data[44..46].copy_from_slice(&(colours as u16).to_be_bytes());
        data[46] = 1;
        data[60..124].fill(0x44);
        for (i, b) in data[128..].iter_mut().enumerate() {
            *b = i as u8;
        }
        Gpc::new(data).unwrap()
    }

    #[test]
    fn tagged_mip_only_hashes_level_zero() {
        let mut g = fixture(14, 0);
        g.data[34] = 2;
        let mut pixels = [0x44; 32];
        pixels[7] = 0xa1;
        assert_eq!(
            name(&g, &g.textures[0], 0xa1).unwrap(),
            format!("tex1_8x8_m_{:016x}_14.png", xxh64(&pixels, 0))
        );
        assert_eq!(g.data[67], 0x44);
        assert_ne!(
            name(&g, &g.textures[0], 0xa0).unwrap(),
            name(&g, &g.textures[0], 0xa1).unwrap()
        );
    }

    #[test]
    fn tagged_indices_select_the_exact_palette_range() {
        for (fmt, colours, range) in [(8, 16, 4..22), (9, 256, 136..326)] {
            let g = fixture(fmt, colours);
            let mut pixels = vec![0x44; g.textures[0].size];
            pixels[7] = 0xa2;
            assert_eq!(
                name(&g, &g.textures[0], 0xa2).unwrap(),
                format!(
                    "tex1_8x8_{:016x}_{:016x}_{fmt}.png",
                    xxh64(&pixels, 0),
                    xxh64(&g.data[128..][range], 0)
                )
            );
        }
    }

    #[test]
    fn original_fallback_preserves_gx_blends_and_palette_alpha() {
        let mut g = fixture(14, 0);
        g.data[60..68].copy_from_slice(&[0xf8, 0, 0, 0, 0xaa, 0xaa, 0xaa, 0xaa]);
        g.data[68..76].copy_from_slice(&[0, 0, 0xf8, 0, 0xff, 0xff, 0xff, 0xff]);
        let rgba = clean_pixels(&g, &g.textures[0]).unwrap();
        assert_eq!(&rgba[96..100], &[159, 0, 0, 255]);
        assert_eq!(&rgba[16..20], &[127, 0, 0, 0]);
        let mut g = fixture(8, 16);
        g.textures[0].tlut_fmt = 2;
        g.data[136..138].copy_from_slice(&[0x2f, 0x00]);
        let rgba = clean_pixels(&g, &g.textures[0]).unwrap();
        assert_eq!(&rgba[..4], &[255, 0, 0, 73]);
    }
    #[test]
    fn explicit_distant_png_wins_only_in_its_own_layer() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let close = custom_textures::file_name(t);
        let distant = format!("far_{close}");
        let png = |color: [u8; 4]| custom_textures::rgba_png(8, 8, &color.repeat(64)).unwrap();
        let mut p = Appearance::default();
        let base = png([0, 0, 110, 255]);
        p.kit.insert(close.clone(), base.clone());
        let render = |p: &Appearance| {
            let (n, f) = views::select(p, &g, &g).unwrap();
            (
                resolve(p, &n[&0], &g, t).unwrap(),
                resolve(p, &f[&0], &g, t).unwrap(),
            )
        };
        let (before, copied) = render(&p);
        assert_eq!(before, copied);
        let far = png([110, 0, 0, 255]);
        p.kit.insert(distant.clone(), far.clone());
        let (after, explicit) = render(&p);
        assert_eq!(before, after);
        assert_eq!(explicit.0, far);
        assert_ne!(before.1, explicit.1);
        p.player_overlay.insert(close, png([0, 200, 0, 128]));
        let (a, b) = render(&p);
        let color =
            |data: &[u8]| custom_textures::decode_png(data, "result").unwrap().2[..4].to_vec();
        assert_eq!(color(&a.0), [0, 100, 55, 255]);
        assert_eq!(color(&b.0), [55, 100, 0, 255]);
        p.player_overlay
            .insert(distant.clone(), png([0, 0, 200, 128]));
        let (near, far) = render(&p);
        assert_eq!(a, near);
        assert_eq!(color(&far.0), [55, 0, 100, 255]);
        p.individual.insert(distant.clone(), base);
        p.kit.insert(distant, vec![1, 2, 3]);
        let (_, f) = views::select(&p, &g, &g).unwrap();
        assert!(resolve(&p, &f[&0], &g, t).is_err());
    }

    #[test]
    fn separate_distant_sheet_requires_the_matching_layer_and_model() {
        let mut near = fixture(14, 0);
        let mut far = fixture(14, 0);
        let grow = |g: &mut Gpc, len| {
            g.textures = (0..len)
                .map(|index| Texture {
                    index,
                    ..g.textures[0].clone()
                })
                .collect();
        };
        grow(&mut near, 18);
        grow(&mut far, 9);
        let mut p = Appearance {
            character: 13,
            ..Default::default()
        };
        let vest = "t12_8x8.png";
        let body = "far_t08_8x8.png";
        p.player_overlay.insert(vest.into(), vec![]);
        p.kit_overlay.insert(body.into(), vec![]);
        p.player_overlay.insert("far_t07_8x8.png".into(), vec![]);
        let error = views::select(&p, &near, &far).err().unwrap().to_string();
        assert!(error.contains(body) && error.contains("player overlay"));
        p.player_overlay.insert(body.into(), vec![]);
        let (_, edits) = views::select(&p, &near, &far).unwrap();
        assert_eq!(edits.len(), 2);
        for bad in ["far_t08_16x16.png", "far_t09_8x8.png"] {
            let mut wrong = Appearance::default();
            wrong.kit.insert(bad.into(), vec![]);
            assert!(views::select(&wrong, &near, &far).is_err());
        }
    }

    #[test]
    fn aliases_and_scaled_art() {
        let g = fixture(14, 0);
        let mut p = Pack::default();
        let image = |w, h, v| custom_textures::rgba_png(w, h, &vec![v; w * h * 4]).unwrap();
        let png = image(64, 64, 255);
        let key = "t00_8x8.png";
        validate(&g.textures[0], key, &png).unwrap();
        for invalid in [image(24, 24, 0), image(8, 16, 0), vec![1, 2, 3]] {
            assert!(validate(&g.textures[0], key, &invalid).is_err());
        }
        insert(&mut p, key.into(), &png).unwrap();
        insert(&mut p, key.into(), &png).unwrap();
        assert!(insert(&mut p, key.into(), &image(64, 64, 0)).is_err());
        assert_eq!(p.files.len(), 1);
        assert_eq!(p.files[key], png);
    }

    #[test]
    #[ignore = "requires local retail extraction"]
    fn retail_models() {
        let d = Disc::folder(std::env::var("USA_DISC").unwrap()).unwrap();
        let dol = Dol::new(d.system("main.dol").unwrap()).unwrap();
        for c in 0..crate::constants::CHAR_NAMES.len() {
            let near = body(&d, &dol, c).unwrap();
            let track = Gpc::new(d.load_subfile(&dol, c * 19).unwrap()).unwrap();
            let far = Gpc::new(d.load_subfile(&dol, c * 19 + 1).unwrap()).unwrap();
            let names = |g: &Gpc| {
                g.textures
                    .iter()
                    .map(|t| name(g, t, 0x10).unwrap())
                    .collect::<Vec<_>>()
            };
            assert_eq!(names(&near), names(&track), "character {c}");
            let pack = build(
                &d,
                &dol,
                &[Appearance {
                    character: c,
                    tag: 0x10,
                    ..Default::default()
                }],
            )
            .unwrap();
            assert_eq!(pack.coverage[0].fallback_near, near.textures.len());
            assert_eq!(pack.coverage[0].fallback_far, far.textures.len());
            for g in [&near, &far] {
                for t in &g.textures {
                    let key = name(g, t, 0x10).unwrap();
                    if t.fmt == 8 {
                        eprintln!("CI4 {c} {}", t.index);
                    }
                    if c == 2 && t.index == 8 {
                        eprintln!("DK t08 tags 10/21: {key} {}", name(g, t, 0x21).unwrap());
                    }
                    assert!(
                        custom_textures::decode_png(&pack.files[&key], &key)
                            .unwrap()
                            .2
                            == clean_pixels(g, t).unwrap()
                    );
                }
            }
        }
    }

    #[test]
    fn layered_marks_follow_the_player_across_kits() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let png = |color: [u8; 4]| custom_textures::rgba_png(8, 8, &color.repeat(64)).unwrap();
        let mark = |color: [u8; 4]| {
            let mut pixels = vec![0; 16 * 16 * 4];
            pixels[..4].copy_from_slice(&color);
            custom_textures::rgba_png(16, 16, &pixels).unwrap()
        };
        let render = |p: &Appearance| {
            let (out, digest) = resolve(p, &Surface::near(t), &g, t).unwrap();
            let (w, h, rgba) = custom_textures::decode_png(&out, &key).unwrap();
            assert_eq!((w, h), (16, 16));
            (rgba, digest)
        };
        let mut p = Appearance::default();
        p.kit.insert(key.clone(), png([0, 0, 200, 127]));
        p.kit_overlay.insert(key.clone(), png([200, 0, 0, 128]));
        p.player_overlay.insert(key.clone(), mark([0, 255, 0, 255]));
        let (first, a) = render(&p);
        assert_eq!(&first[..8], &[0, 255, 0, 127, 100, 0, 100, 127]);
        p.player_overlay
            .insert(key.clone(), mark([255, 255, 0, 255]));
        let (second, b) = render(&p);
        assert_ne!(a, b);
        assert_eq!(&first[4..], &second[4..]);
        p.kit.insert(key.clone(), png([0, 200, 0, 127]));
        let (traded, c) = render(&p);
        assert_ne!(b, c);
        assert_eq!(&traded[..4], &second[..4]);
        assert_eq!(&traded[4..8], &[100, 100, 0, 127]);
        p.individual.insert(key.clone(), png([0, 0, 200, 127]));
        assert_eq!(render(&p).0, second);
        assert_eq!(paint([20, 30, 40, 0], [1, 2, 3, 255]), [20, 30, 40, 0]);
    }

    #[test]
    fn no_hidden_or_empty_overlays() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let mut p = Appearance::default();
        let solid = |color: [u8; 4]| custom_textures::rgba_png(8, 8, &color.repeat(64)).unwrap();
        p.kit_overlay.insert(key.clone(), solid([255, 0, 0, 255]));
        assert!(resolve(&p, &Surface::near(t), &g, t).is_ok());
        for alpha in [0, 255] {
            p.player_overlay
                .insert(key.clone(), solid([0, 255, 0, alpha]));
            assert!(resolve(&p, &Surface::near(t), &g, t).is_err());
        }
        p.player_overlay.clear();
        p.individual.insert(key.clone(), solid([10, 20, 30, 0]));
        assert!(resolve(&p, &Surface::near(t), &g, t).is_err());
    }

    #[test]
    fn compare_visible_pixels_across_transparency_and_exact_scaling() {
        let simple = [
            [10, 20, 30, 255],
            [40, 50, 60, 0],
            [10, 20, 30, 127],
            [70, 80, 90, 1],
            [10, 20, 30, 255],
            [80, 90, 100, 0],
        ];
        let digest = visible_digest(3, simple.as_flattened().to_vec());
        for scale in [1, 2, 3, 4, 8, 16] {
            let mut large = vec![];
            for y in 0..2 * scale {
                for x in 0..3 * scale {
                    let mut px = simple[(y / scale) * 3 + x / scale];
                    if px[3] == 0 {
                        px[0] = x as u8;
                        px[1] = y as u8;
                    }
                    large.extend_from_slice(&px);
                }
            }
            assert_eq!(visible_digest(3 * scale, large.clone()), digest);
            large[0] += 1;
            assert_ne!(visible_digest(3 * scale, large), digest);
        }
        assert_ne!(visible_digest(2, simple.as_flattened().to_vec()), digest);
    }

    #[test]
    fn replacement_bytes_stay_distinct_when_the_looks_match() {
        let g = fixture(14, 0);
        let t = &g.textures[0];
        let key = custom_textures::file_name(t);
        let replacement = |scale: usize, value: u8| {
            let mut p = Appearance::default();
            let mut rgba = [value, 10, 10, 0].repeat(64 * scale * scale);
            rgba[..32 * scale * scale * 4]
                .copy_from_slice(&[0, 80, 0, 255].repeat(32 * scale * scale));
            let png = custom_textures::rgba_png(8 * scale, 8 * scale, &rgba).unwrap();
            p.individual.insert(key.clone(), png.clone());
            let (stored, look) = resolve(&p, &Surface::near(t), &g, t).unwrap();
            assert_eq!(stored, png);
            (stored, look)
        };
        let a = replacement(1, 1);
        let b = replacement(4, 2);
        assert_ne!(a.0, b.0);
        assert_eq!(a.1, b.1);
    }
}
